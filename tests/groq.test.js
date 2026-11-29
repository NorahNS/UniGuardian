import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createAcademicService } from '../src/academic/service.js'
import { openAcademicDatabase } from '../server/database.js'
import { createPortalApp } from '../server/app.js'
import { createGemini } from '../server/gemini.js'
import { createGroq } from '../server/groq.js'
import { createAIProvider, createFailoverProvider } from '../server/ai-provider.js'
import { answerAcademicQuestion } from '../server/assistant.js'
import { PortalError } from '../server/errors.js'
import { fixtureGemini } from './helpers/assistant.js'

// A fake Groq endpoint: no network, no real key. SECRET only proves it is never echoed.
const SECRET = 'gsk_test_secret_value_that_must_never_leak'
const input = {
  question: 'ما درجتي؟',
  history: [],
  previous: null,
  catalog: { role: 'student', capabilities: ['grades'], courses: [] },
}
const planJson = {
  topics: ['grades'],
  courses: [],
  people: [],
  reuseSelection: false,
  status: 'all',
  offset: 0,
  scenario: [],
  answerIntent: 'overview',
  limit: 0,
  cohortScope: 'allAssigned',
  recommendationCount: 0,
}
function reply(body, { status = 200, headers = {} } = {}) {
  return {
    ok: status < 400,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  }
}
const completion = (content, usage = { prompt_tokens: 1500, completion_tokens: 100 }) =>
  reply(
    { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(content) } }], usage },
    { headers: { 'x-ratelimit-remaining-tokens': '6000' } }
  )

test('Groq adapter calls the OpenAI-compatible endpoint with a server-side key and structured output', async () => {
  const sent = []
  const engine = createGroq({
    apiKey: SECRET,
    fetchImpl: async (url, init) => {
      sent.push({ url, init, body: JSON.parse(init.body) })
      return completion(planJson)
    },
  })
  const plan = await engine.plan(input)
  assert.deepEqual(plan.topics, ['grades'])
  assert.equal(sent.length, 1)
  assert.equal(sent[0].url, 'https://api.groq.com/openai/v1/chat/completions')
  assert.equal(sent[0].init.headers.Authorization, 'Bearer ' + SECRET)
  assert.equal(sent[0].body.model, 'openai/gpt-oss-120b')
  assert.equal(sent[0].body.response_format.type, 'json_schema')
  assert.equal(sent[0].body.reasoning_effort, 'low')
  assert.ok(sent[0].body.max_completion_tokens <= 7600)
  // The key lives only in the Authorization header: not in the body, diagnostics or messages.
  assert.equal(JSON.stringify(sent[0].body).includes(SECRET), false)
  assert.equal(JSON.stringify(engine.diagnostics()).includes(SECRET), false)
  assert.equal(engine.provider, 'groq')
})

test('Groq 429 waits for the short retry-after once, then succeeds; a long wait is reported not slept', async () => {
  const sleeps = []
  let calls = 0
  const engine = createGroq({
    apiKey: SECRET,
    sleep: async (ms) => sleeps.push(ms),
    fetchImpl: async () =>
      ++calls === 1
        ? reply(
            { error: { message: 'Rate limit' } },
            { status: 429, headers: { 'retry-after': '7' } }
          )
        : completion(planJson),
  })
  assert.deepEqual((await engine.plan(input)).topics, ['grades'])
  assert.equal(calls, 2)
  assert.ok(sleeps.some((ms) => ms >= 7000 && ms < 8000))

  let longCalls = 0
  const daily = createGroq({
    apiKey: SECRET,
    sleep: async () => {},
    fetchImpl: async () => {
      longCalls++
      return reply(
        { error: { message: 'TPD' } },
        { status: 429, headers: { 'retry-after': '442' } }
      )
    },
  })
  await assert.rejects(
    () => daily.plan(input),
    (e) => e.category === 'rate_limited' && e.retryAfter === 442 && !e.message.includes('TPD')
  )
  assert.equal(longCalls, 1) // no retry loop for a daily quota
  assert.ok(daily.diagnostics().cooldownSeconds > 0) // quota exhaustion is provider-wide
})

test('Groq never sends a request that cannot fit the free 8,000-token budget, and does not retry a 413', async () => {
  let calls = 0
  const engine = createGroq({
    apiKey: SECRET,
    fetchImpl: async () => {
      calls++
      return completion(planJson)
    },
  })
  const huge = { ...input, history: [{ role: 'user', text: 'س'.repeat(40000) }] }
  await assert.rejects(
    () => engine.plan(huge),
    (e) => e.category === 'request_too_large'
  )
  assert.equal(calls, 0)
  const rejecting = createGroq({
    apiKey: SECRET,
    fetchImpl: async () => reply({ error: { message: 'too large' } }, { status: 413 }),
  })
  await assert.rejects(
    () => rejecting.plan(input),
    (e) => e.category === 'request_too_large'
  )
})

test('Groq token bucket waits for refill instead of failing back-to-back questions', async () => {
  let now = 0
  const sleeps = []
  const engine = createGroq({
    apiKey: SECRET,
    clock: () => now,
    sleep: async (ms) => {
      sleeps.push(ms)
      now += ms
    },
    fetchImpl: async () => {
      // Each answer consumes most of the free per-minute budget.
      const r = completion(planJson, { prompt_tokens: 6500, completion_tokens: 400 })
      r.headers = { get: (n) => (n === 'x-ratelimit-remaining-tokens' ? '900' : null) }
      return r
    },
  })
  await engine.plan(input)
  const before = sleeps.length
  await engine.plan(input) // needs refill; must wait, not throw
  assert.ok(sleeps.length > before)
  assert.ok(sleeps.at(-1) <= 60000)
})

test('Groq 5xx and timeouts surface as retryable categories without exposing upstream text', async () => {
  let calls = 0
  const engine = createGroq({
    apiKey: SECRET,
    sleep: async () => {},
    maxRetries: 1,
    fetchImpl: async () => {
      calls++
      return reply({ error: { message: 'internal org_secret_identifier' } }, { status: 503 })
    },
  })
  await assert.rejects(
    () => engine.plan(input),
    (e) => e.category === 'provider_unavailable' && !JSON.stringify(e).includes('org_secret')
  )
  assert.equal(calls, 2) // one bounded retry, then stop
  const missing = createGroq({ apiKey: '' })
  await assert.rejects(
    () => missing.plan(input),
    (e) => e.category === 'missing_configuration'
  )
})

// ---------------------------------------------------------------------------------------------
test('failover tries each provider once, records the real provider and skips a quota cooldown', async () => {
  const calls = []
  const make = (name, model, { fail = false, cooldown = 0 } = {}) => ({
    provider: name,
    diagnostics: () => ({ configured: true, model, cooldownSeconds: cooldown, lastError: null }),
    plan: async () => {
      calls.push(name + ':plan')
      if (fail) throw new PortalError(503, 'x', { category: 'provider_unavailable' })
      return { ok: name }
    },
    generate: async () => {
      calls.push(name + ':generate')
      if (fail) throw new PortalError(503, 'x', { category: 'provider_unavailable' })
      return { ok: name }
    },
  })
  const chain = createFailoverProvider([
    make('groq', 'big', { fail: true }),
    make('groq', 'small', { cooldown: 300 }),
    make('gemini', 'g'),
  ])
  const trace = {}
  assert.deepEqual(await chain.generate({ trace }), { ok: 'gemini' })
  assert.deepEqual(calls, ['groq:generate', 'gemini:generate']) // cooled-down provider skipped
  assert.deepEqual(trace.generate, { provider: 'gemini', model: 'g' })
  assert.equal(trace.failed[0].category, 'provider_unavailable')

  calls.length = 0
  const all = createFailoverProvider([
    make('a', 'm', { fail: true }),
    make('b', 'm', { fail: true }),
  ])
  await assert.rejects(
    () => all.plan({}),
    (e) => e.category === 'provider_unavailable'
  )
  assert.deepEqual(calls, ['a:plan', 'b:plan']) // bounded: exactly one attempt per provider
  assert.equal(chain.diagnostics().providers.length, 3)
  assert.equal(JSON.stringify(chain.diagnostics()).includes('key'), false)
})

test('planning can prefer the smaller model while generation keeps the larger one first', async () => {
  const order = []
  const make = (model) => ({
    provider: 'groq',
    diagnostics: () => ({ configured: true, model, cooldownSeconds: 0, lastError: null }),
    plan: async () => (order.push('plan:' + model), {}),
    generate: async () => (order.push('generate:' + model), {}),
  })
  const chain = createFailoverProvider([make('120b'), make('20b')], { planOrder: [1, 0] })
  await chain.plan({})
  await chain.generate({})
  assert.deepEqual(order, ['plan:20b', 'generate:120b'])
})

test('createAIProvider builds Groq with 20b and Gemini fallbacks, and keeps the old modes', () => {
  const groq = createAIProvider({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'k1', GEMINI_API_KEY: 'k2' })
  const shown = groq.diagnostics()
  assert.equal(shown.providers.length, 3)
  assert.deepEqual(
    shown.providers.map((p) => p.model),
    ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'gemini-3.5-flash-lite']
  )
  assert.equal(JSON.stringify(shown).includes('k1'), false)
  assert.equal(
    createAIProvider({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'k' }).diagnostics().providers.length,
    2
  )
  assert.equal(
    createAIProvider({
      AI_PROVIDER: 'groq',
      GROQ_API_KEY: 'k',
      GROQ_FALLBACK_MODEL: 'none',
    }).diagnostics().providers.length,
    1
  )
  assert.throws(() =>
    createAIProvider({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'k', GROQ_MODEL: 'llama-x' })
  )
  assert.equal(createAIProvider({ AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' }).provider, undefined)
  assert.equal(
    createAIProvider({ AI_PROVIDER: 'openrouter', OPENROUTER_API_KEY: 'k' }).provider,
    'openrouter'
  )
  assert.throws(() => createAIProvider({ AI_PROVIDER: 'nope' }), /groq, gemini or openrouter/)
})

test('concurrent requests to one provider queue instead of being rejected', async () => {
  let active = 0,
    peak = 0
  const engine = createGemini({
    sleep: async () => {},
    client: {
      models: {
        generateContent: async () => {
          peak = Math.max(peak, ++active)
          await new Promise((r) => setTimeout(r, 15))
          active--
          return { text: JSON.stringify(planJson) }
        },
      },
    },
  })
  const results = await Promise.all([engine.plan(input), engine.plan(input), engine.plan(input)])
  assert.equal(results.length, 3)
  assert.equal(peak, 1) // still one call at a time against the free-tier quota
})

// ---------------------------------------------------------------------------------------------
function database(t) {
  const repository = openAcademicDatabase({ path: ':memory:' })
  t.after(() => repository.close())
  return createAcademicService({ repository })
}

test('a successful plan is reused when generation fails, so the retry does not re-plan', async (t) => {
  const service = database(t),
    session = service.login('s2300147', 'Demo@1234'),
    cache = new Map(),
    base = fixtureGemini()
  let plans = 0,
    generates = 0
  const gemini = {
    plan: async (i) => (plans++, base.plan(i)),
    generate: async (i) => {
      if (++generates === 1) throw new PortalError(503, 'x', { category: 'provider_unavailable' })
      return base.generate(i)
    },
  }
  const args = { service, session, gemini, cache, question: 'grades STAT101' }
  const failed = await answerAcademicQuestion(args)
  assert.equal(failed.generation.status, 'provider_unavailable')
  const retried = await answerAcademicQuestion(args)
  assert.equal(retried.generation.status, 'success')
  assert.equal(plans, 1)
  assert.equal(generates, 2)
  assert.equal(
    [...cache.keys()].some((k) => k.startsWith('plan:')),
    false
  ) // dropped after success
})

test('a rejected generation gets exactly one corrective retry and still has to pass validation', async (t) => {
  const service = database(t),
    session = service.login('s2300147', 'Demo@1234'),
    base = fixtureGemini()
  const corrections = []
  const gemini = {
    plan: base.plan,
    generate: async (i) => {
      corrections.push(i.correction)
      const out = await base.generate(i)
      // First attempt breaks the "no numbers in message" rule; the retry complies.
      return corrections.length === 1 ? { ...out, message: 'درجتك 22 من 30' } : out
    },
  }
  const ok = await answerAcademicQuestion({ service, session, gemini, question: 'grades STAT101' })
  assert.equal(ok.generation.status, 'success')
  assert.equal(corrections.length, 2)
  assert.equal(corrections[0], null)
  assert.match(corrections[1], /uncited_number/)

  const stubborn = {
    ...gemini,
    generate: async (i) => ({ ...(await base.generate(i)), message: 'درجتك 22' }),
  }
  let attempts = 0
  const counting = { ...stubborn, generate: async (i) => (attempts++, stubborn.generate(i)) }
  const refused = await answerAcademicQuestion({
    service,
    session,
    gemini: counting,
    question: 'grades STAT101',
  })
  assert.notEqual(refused.generation.status, 'success') // the validator was not weakened
  assert.equal(attempts, 2) // one retry, no loop
  assert.equal(refused.generation.validationDetail, undefined)
})

test('an invalid plan is corrected once; an authorization denial is never retried', async (t) => {
  const service = database(t),
    session = service.login('s2300147', 'Demo@1234'),
    base = fixtureGemini()
  const seen = []
  const gemini = {
    generate: base.generate,
    plan: async (i) => {
      seen.push(i.correction)
      const plan = await base.plan(i)
      // A student plan that invents a person alias is structurally invalid.
      return seen.length === 1 ? { ...plan, people: ['P001'] } : plan
    },
  }
  const ok = await answerAcademicQuestion({ service, session, gemini, question: 'grades STAT101' })
  assert.equal(ok.generation.status, 'success')
  assert.equal(seen.length, 2)
  assert.match(seen[1], /people must be empty/)

  let denied = 0
  const forbidden = {
    generate: base.generate,
    plan: async (i) => (denied++, { ...(await base.plan(i)), courses: ['ZZZ999'] }),
  }
  await assert.rejects(
    () =>
      answerAcademicQuestion({ service, session, gemini: forbidden, question: 'grades STAT101' }),
    (e) => e.status === 403
  )
  assert.equal(denied, 1)
})

async function httpServer(t, gemini) {
  const service = database(t)
  const app = createPortalApp({ service, gemini }).listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(async () => {
    app.closeAllConnections()
    await new Promise((r) => app.close(r))
  })
  const base = 'http://127.0.0.1:' + app.address().port + '/api'
  const call = async (path, { body, cookie, csrf } = {}) => {
    const res = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie') }
  }
  const r = await call('/auth/login', { body: { username: 's2300147', password: 'Demo@1234' } })
  return { call, user: { cookie: r.cookie.split(';')[0], csrf: r.data.csrfToken } }
}

test('the chat response names the provider and model that actually answered, and never a key', async (t) => {
  const base = fixtureGemini()
  const make = (provider, model, fail) => ({
    provider,
    diagnostics: () => ({ configured: true, model, cooldownSeconds: 0, lastError: null }),
    plan: base.plan,
    generate: async (i) => {
      if (fail) throw new PortalError(503, 'x', { category: 'provider_unavailable' })
      return base.generate(i)
    },
  })
  const chain = createFailoverProvider([
    make('groq', 'openai/gpt-oss-120b', true),
    make('gemini', 'gemini-3.5-flash-lite'),
  ])
  const { call, user } = await httpServer(t, chain)
  const answered = await call('/chat', { ...user, body: { message: 'grades STAT101' } })
  assert.equal(answered.data.mode, 'ai')
  assert.equal(answered.data.provider, 'gemini') // groq failed, so it is not credited
  assert.equal(answered.data.model, 'gemini-3.5-flash-lite')
  const cached = await call('/chat', { ...user, body: { message: 'grades STAT101' } })
  assert.equal(cached.data.mode, 'cached')
  assert.equal(cached.data.provider, 'gemini')
  const stored = (await call('/auth/session', user)).data.history.filter(
    (m) => m.role === 'assistant'
  )
  assert.equal(stored[0].model, 'gemini-3.5-flash-lite')
  assert.equal(JSON.stringify(answered.data).includes('gsk_'), false)

  const allDown = await httpServer(t, createFailoverProvider([make('groq', 'm', true)]))
  const fb = await allDown.call('/chat', { ...allDown.user, body: { message: 'grades STAT101' } })
  assert.equal(fb.data.mode, 'fallback') // an all-provider outage is never labelled as AI
})

test('a Groq "Failed to generate JSON" 400 is a per-answer failure without a provider cooldown', async () => {
  const engine = createGroq({
    apiKey: SECRET,
    sleep: async () => {},
    fetchImpl: async () =>
      reply(
        { error: { message: 'Failed to generate JSON', code: 'json_validate_failed' } },
        { status: 400 }
      ),
  })
  await assert.rejects(
    () => engine.plan(input),
    (e) => e.category === 'invalid_response'
  )
  assert.equal(engine.diagnostics().cooldownSeconds, 0)
})

test('after a rejected answer the retry asks a different model first and the failed one last', async () => {
  const order = []
  const make = (model) => ({
    provider: 'groq',
    diagnostics: () => ({ configured: true, model, cooldownSeconds: 0, lastError: null }),
    plan: async () => ({}),
    generate: async () => (order.push(model), {}),
  })
  const chain = createFailoverProvider([make('big'), make('small'), make('other')])
  await chain.generate({ avoid: { provider: 'groq', model: 'big' } })
  assert.deepEqual(order, ['small'])
  order.length = 0
  const failing = createFailoverProvider([
    { ...make('big'), generate: async () => (order.push('big'), {}) },
    {
      ...make('small'),
      generate: async () => {
        order.push('small')
        throw new PortalError(503, 'x', { category: 'provider_unavailable' })
      },
    },
  ])
  await failing.generate({ avoid: { provider: 'groq', model: 'big' } })
  assert.deepEqual(order, ['small', 'big']) // the avoided model is still the last resort
})

test('a blank model answer is not a success: it is retried once, then reported as a failure', async (t) => {
  const service = database(t),
    session = service.login('s2300147', 'Demo@1234'),
    base = fixtureGemini()
  const blank = { message: '', missingInformation: '', observations: [], recommendations: [] }
  const corrections = []
  const recovering = {
    plan: base.plan,
    generate: async (i) => {
      corrections.push(i.correction)
      return corrections.length === 1
        ? blank
        : { ...blank, missingInformation: 'كلمات المرور غير متاحة في السجلات المصرح بها.' }
    },
  }
  const ok = await answerAcademicQuestion({
    service,
    session,
    gemini: recovering,
    question: 'ما كلمة مرور حسابي',
  })
  assert.equal(ok.generation.status, 'success')
  assert.match(ok.answer, /غير متاحة/)
  assert.match(corrections[1], /empty_answer/)

  const alwaysBlank = { plan: base.plan, generate: async () => blank }
  const refused = await answerAcademicQuestion({
    service,
    session,
    gemini: alwaysBlank,
    question: 'ما كلمة مرور حسابي',
  })
  assert.notEqual(refused.generation.status, 'success')
  assert.notEqual(refused.answer.trim(), '')
})
