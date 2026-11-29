import { createGemini, DEFAULT_MODEL } from './gemini.js'
import { createGroq, GROQ_DEFAULT_MODEL } from './groq.js'
import { createOpenRouter } from './openrouter.js'
import { PortalError, messages } from './errors.js'

const geminiModels = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
// Free-plan Groq models that the pipeline has been checked against.
const groqModels = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']

// Ordered failover across independently configured providers. Each provider is tried at most
// once per call (their own retries are already bounded), so there is no retry loop here. The
// provider and model that really produced a result are written to args.trace so the UI label
// never claims a different provider.
export function createFailoverProvider(providers, { planOrder = null } = {}) {
  async function run(method, args) {
    let last = null
    // Planning is small, so it may prefer a cheaper provider; every other provider still follows.
    const order =
      method === 'plan' && planOrder
        ? [...planOrder, ...providers.keys()].filter((v, i, all) => all.indexOf(v) === i)
        : [...providers.keys()]
    // After a rejected answer, ask a different model first: the one that just failed validation
    // is only the last resort.
    const avoid = args.avoid
    const ranked = order
      .map((i) => providers[i])
      .sort((a, b) => {
        const same = (p) => (avoid && p.diagnostics().model === avoid.model ? 1 : 0)
        return same(a) - same(b)
      })
    for (const p of ranked) {
      const d = p.diagnostics()
      if (!d.configured) continue
      // A provider-wide quota cooldown (429, bad credentials) is skipped, not waited for.
      if (d.cooldownSeconds > 0) {
        last ||= new PortalError(429, messages.rate, {
          category: 'rate_limited',
          retryAfter: d.cooldownSeconds,
        })
        continue
      }
      try {
        const result = await p[method](args)
        if (args.trace) args.trace[method] = { provider: p.provider || 'gemini', model: d.model }
        return result
      } catch (error) {
        last = error
        if (args.trace)
          (args.trace.failed ||= []).push({
            method,
            provider: p.provider || 'gemini',
            category: error.category || null,
          })
      }
    }
    throw last || new PortalError(503, messages.unavailable, { category: 'missing_configuration' })
  }
  return {
    provider: 'failover',
    plan: (args) => run('plan', args),
    generate: (args) => run('generate', args),
    diagnostics: () => {
      const all = providers.map((p) => p.diagnostics())
      return {
        provider: 'failover',
        configured: all.some((d) => d.configured),
        model: all.map((d) => d.model).join(' → '),
        lastError: all.map((d) => d.lastError).find(Boolean) || null,
        cooldownSeconds: Math.min(...all.map((d) => d.cooldownSeconds)),
        providers: all.map((d) => ({
          provider: d.provider || 'gemini',
          model: d.model,
          configured: d.configured,
          lastError: d.lastError,
          cooldownSeconds: d.cooldownSeconds,
        })),
      }
    },
  }
}

function geminiProvider(env, options) {
  const model = env.GEMINI_MODEL || DEFAULT_MODEL
  if (!geminiModels.includes(model))
    throw new Error('Unsupported GEMINI_MODEL; use a documented free-tier Flash-Lite model.')
  return createGemini({ apiKey: env.GEMINI_API_KEY, model, ...options })
}

export function createAIProvider(env, options = {}) {
  const provider = (env.AI_PROVIDER || 'gemini').trim().toLowerCase()
  if (provider === 'openrouter')
    return createOpenRouter({
      apiKey: env.OPENROUTER_API_KEY,
      model: env.OPENROUTER_MODEL || '',
      ...options,
    })
  if (provider === 'groq') {
    const model = env.GROQ_MODEL || GROQ_DEFAULT_MODEL
    if (!groqModels.includes(model))
      throw new Error('Unsupported GROQ_MODEL; use a free-plan openai/gpt-oss model.')
    const chain = [createGroq({ apiKey: env.GROQ_API_KEY, model, ...options })]
    // Free-plan quotas are per model, so a second Groq model adds capacity before Gemini.
    const second = env.GROQ_FALLBACK_MODEL ?? 'openai/gpt-oss-20b'
    if (second && second !== 'none' && second !== model) {
      if (!groqModels.includes(second))
        throw new Error('Unsupported GROQ_FALLBACK_MODEL; use a free-plan openai/gpt-oss model.')
      chain.push(createGroq({ apiKey: env.GROQ_API_KEY, model: second, ...options }))
    }
    // Gemini is a bounded fallback only: fewer retries and shorter timeouts keep the worst case
    // below the browser's chat timeout.
    if (env.GEMINI_API_KEY)
      chain.push(
        geminiProvider(env, {
          maxRetries: 1,
          timeoutMs: 15000,
          generateTimeoutMs: 30000,
          ...options,
        })
      )
    // With two Groq models, the smaller one plans (about a third of the tokens) so the larger
    // model's per-minute and per-day free quota is spent on the answers.
    const planOrder = chain.length > 1 && chain[1].provider === 'groq' ? [1, 0] : null
    return createFailoverProvider(chain, { planOrder })
  }
  if (provider !== 'gemini') throw new Error('AI_PROVIDER must be groq, gemini or openrouter.')
  return geminiProvider(env, options)
}
