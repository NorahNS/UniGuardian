import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createAcademicService } from '../src/academic/service.js'
import { openAcademicDatabase } from '../server/database.js'
import { createPortalApp } from '../server/app.js'
import { fixtureGemini } from './helpers/assistant.js'
import { validateGroundedResponse } from '../server/assistant.js'

async function setup(t, options = {}) {
  const repository = openAcademicDatabase({ path: ':memory:' }),
    service = createAcademicService({ repository })
  const calls = [],
    plans = [],
    gemini =
      options.gemini ||
      fixtureGemini({ onGenerate: (i) => calls.push(i), onPlan: (i) => plans.push(i) })
  const server = createPortalApp({ service, gemini, ...options }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.closeAllConnections()
    await new Promise((r) => server.close(r))
    repository.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  async function request(path, { body, cookie, csrf, headers = {} } = {}) {
    const res = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie') }
  }
  async function login(username = 's2300147', password = 'Demo@1234') {
    const r = await request('/auth/login', { body: { username, password } })
    assert.equal(r.status, 200)
    return { cookie: r.cookie.split(';')[0], csrf: r.data.csrfToken, data: r.data }
  }
  return { request, login, calls, plans, service, repository }
}
test('all existing role accounts authenticate with private HttpOnly server sessions', async (t) => {
  const api = await setup(t)
  for (const [username, password, role] of [
    ['s2300147', 'Demo@1234', 'student'],
    ['f1001', 'Faculty@2026', 'faculty'],
    ['emp2001', 'Affairs@2026', 'affairs'],
    ['emp2002', 'Affairs@2026', 'affairs'],
  ]) {
    const r = await api.request('/auth/login', { body: { username, password } })
    assert.equal(r.status, 200)
    assert.equal(r.data.session.role, role)
    assert.match(r.cookie, /HttpOnly/)
    assert.match(r.cookie, /SameSite=Strict/)
    assert.equal(r.data.view.users, undefined)
    assert.equal(JSON.stringify(r.data).includes(password), false)
  }
  assert.equal(
    (await api.request('/auth/login', { body: { username: 'f1001', password: 'wrong' } })).status,
    401
  )
})
test('forged, expired and revoked sessions cannot query or call Gemini', async (t) => {
  let now = 1000
  const api = await setup(t, { clock: () => now, sessionTtlMs: 1000 })
  assert.equal((await api.request('/portal/view')).status, 401)
  assert.equal(
    (
      await api.request('/chat', {
        cookie: 'uniguardian_session=forged',
        body: { message: 'grades' },
      })
    ).status,
    401
  )
  const user = await api.login()
  now = 2001
  assert.equal((await api.request('/portal/view', user)).status, 401)
  const other = await api.login()
  await api.request('/auth/logout', { ...other, body: {} })
  assert.equal((await api.request('/chat', { ...other, body: { message: 'grades' } })).status, 401)
  assert.equal(api.plans.length, 0)
})
test('browser roles, identities, histories, invalid CSRF and external origins are rejected', async (t) => {
  const api = await setup(t),
    user = await api.login()
  for (const extra of [{ role: 'affairs' }, { userId: 'USR034' }, { history: [] }])
    assert.equal(
      (await api.request('/chat', { ...user, body: { message: 'grades', ...extra } })).status,
      400
    )
  assert.equal(
    (await api.request('/chat', { cookie: user.cookie, body: { message: 'grades' } })).status,
    403
  )
  assert.equal(
    (
      await api.request('/chat', {
        ...user,
        headers: { Origin: 'https://other.example' },
        body: { message: 'grades' },
      })
    ).status,
    403
  )
  assert.equal(
    (await api.request('/portal/actions', { ...user, body: { action: 'login', args: [] } })).status,
    400
  )
  assert.equal(api.plans.length, 0)
})
test('Gemini understands Arabic questions and receives only relevant anonymized SQL evidence', async (t) => {
  const api = await setup(t),
    user = await api.login()
  const result = await api.request('/chat', { ...user, body: { message: 'كم جبت في STAT101؟' } })
  assert.equal(result.status, 200)
  assert.equal(result.data.generation.status, 'success')
  assert.match(result.data.answer, /22\/30/)
  assert.equal(api.plans.length, 1)
  assert.equal(api.calls.length, 1)
  const rows = api.calls[0].context.records.filter((r) => r.topic === 'grades')
  assert.ok(rows.length > 0)
  assert.ok(rows.every((r) => r.courseId === 'STAT101' && r.person === 'P001'))
  assert.doesNotMatch(
    JSON.stringify([...api.plans, ...api.calls]),
    /Sara Ahmed|S2300147|Demo@1234|adminNote|Faculty@2026/
  )
})
test('cross-student IDs and unassigned faculty courses are denied before the provider', async (t) => {
  const api = await setup(t),
    student = await api.login()
  assert.equal(
    (await api.request('/chat', { ...student, body: { message: 'grades S2600002' } })).status,
    403
  )
  const faculty = await api.login('f1001', 'Faculty@2026')
  assert.equal(
    (await api.request('/chat', { ...faculty, body: { message: 'grades ENG103' } })).status,
    403
  )
  assert.equal(api.plans.length, 0)
})
test('model query plans cannot escalate administrative access to faculty assessments', async (t) => {
  const engine = fixtureGemini({
    select: () => ({
      topics: ['grades'],
      courses: [],
      people: [],
      reuseSelection: false,
      status: 'all',
      offset: 0,
      scenario: [],
    }),
  })
  const api = await setup(t, { gemini: engine }),
    employee = await api.login('emp2001', 'Affairs@2026')
  assert.equal(
    (await api.request('/chat', { ...employee, body: { message: 'help me' } })).status,
    403
  )
  const session = api.service.login('f1001', 'Faculty@2026')
  const rows = api.service.chatRecords(session, {
    topics: ['grades'],
    courses: [],
    people: ['P001'],
    status: 'all',
    offset: 0,
  }).records
  assert.ok(rows.every((r) => ['STAT101', 'IT404'].includes(r.courseId)))
})
test('both administrative accounts retain campus restrictions and gender-specific titles', async (t) => {
  const api = await setup(t)
  for (const [id, title, center] of [
    ['emp2001', 'أخصائية شؤون الطلاب', 'Dammam'],
    ['emp2002', 'أخصائي شؤون الطلاب', 'Riyadh'],
  ]) {
    const user = await api.login(id, 'Affairs@2026'),
      r = await api.request('/chat', { ...user, body: { message: 'وش مسماي الوظيفي؟' } })
    assert.equal(r.data.generation.status, 'success')
    assert.ok(r.data.answer.includes(title))
    const records = api.service.chatRecords(api.service.login(id, 'Affairs@2026'), {
      topics: ['students'],
      courses: [],
      people: [],
      status: 'all',
      offset: 0,
    }).records
    assert.ok(records.every((r) => r.learningCenter === center))
  }
})
test('database updates appear in fresh AI context and generated answers', async (t) => {
  const api = await setup(t),
    user = await api.login(),
    faculty = api.service.login('f1001', 'Faculty@2026')
  await api.request('/chat', { ...user, body: { message: 'grades STAT101' } })
  api.service.grade(faculty, 'GRD001', 29)
  const r = await api.request('/chat', { ...user, body: { message: 'grades STAT101' } })
  assert.match(r.data.answer, /29\/30/)
  assert.equal(api.calls.at(-1).context.records.find((r) => r.id === 'GRD001').score, 29)
})
test('follow-ups carry exact subjects, bounded history and newly retrieved evidence', async (t) => {
  const api = await setup(t),
    user = await api.login('f1001', 'Faculty@2026')
  const first = await api.request('/chat', { ...user, body: { message: 'مين الطلاب المتعثرين؟' } })
  assert.equal(first.data.generation.status, 'success')
  const next = await api.request('/chat', { ...user, body: { message: 'رتبهم حسب الأولوية' } })
  assert.equal(next.data.generation.status, 'success')
  assert.ok(api.plans[1].previous.people.length > 0)
  assert.equal(api.plans[1].history[0].role, 'user')
  assert.ok(
    api.calls[1].context.records
      .filter((r) => r.topic === 'risk')
      .every((r) => api.plans[1].previous.people.includes(r.person))
  )
  assert.equal((await api.request('/auth/session', user)).data.history.length, 4)
})
test('GPA scenarios use the existing deterministic backend calculator', async (t) => {
  const api = await setup(t),
    user = await api.login()
  const r = await api.request('/chat', {
    ...user,
    body: { message: 'What if I get A in all courses?' },
  })
  assert.equal(r.data.generation.status, 'success')
  const scenario = api.calls[0].context.records.find((r) => r.topic === 'gpa')
  assert.equal(scenario.cumulativeGPA, 3.56)
  assert.equal(scenario.semesterGPA, 4)
  assert.match(scenario.assumptions, /Not an official GPA/)
})
test('unsupported grades, ratios, dates, people and citations are rejected', () => {
  const context = {
    records: [
      {
        sourceId: 'g1',
        topic: 'grades',
        score: 22,
        outOf: 30,
        person: 'P001',
        courseId: 'STAT101',
      },
    ],
  }
  for (const item of [
    { text: 'Score 29/30', sourceIds: ['g1'] },
    { text: 'Score 30/30', sourceIds: ['g1'] },
    { text: 'Due 2026-12-31', sourceIds: ['g1'] },
    { text: 'P099 needs help', sourceIds: ['g1'] },
    { text: 'Score 22/30', sourceIds: ['unknown'] },
  ]) {
    assert.throws(
      () =>
        validateGroundedResponse(
          { message: '', missingInformation: '', observations: [item], recommendations: [] },
          context
        ),
      (e) => e.category === 'invalid_response'
    )
  }
})
test('provider errors return truthful non-AI fallbacks without raw credentials', async (t) => {
  const api = await setup(t, {
      gemini: {
        plan: async () => {
          throw { status: 429, message: 'private-key-value' }
        },
      },
    }),
    user = await api.login()
  const r = await api.request('/chat', { ...user, body: { message: 'grades STAT101' } })
  assert.equal(r.status, 200)
  assert.equal(r.data.generation.status, 'rate_limited')
  assert.match(r.data.answer, /تعذر إعداد رد بالذكاء الاصطناعي/)
  assert.match(r.data.answer, /22\/30/)
  assert.equal(JSON.stringify(r.data).includes('private-key-value'), false)
})
test('logout revokes in-flight answers and concurrent messages are rejected', async (t) => {
  let start, release
  const started = new Promise((r) => {
      start = r
    }),
    blocked = new Promise((r) => {
      release = r
    })
  const engine = fixtureGemini(),
    api = await setup(t, {
      gemini: {
        ...engine,
        plan: async (i) => {
          start()
          await blocked
          return engine.plan(i)
        },
      },
    }),
    user = await api.login()
  const pending = api.request('/chat', { ...user, body: { message: 'grades STAT101' } })
  await started
  assert.equal(
    (await api.request('/chat', { ...user, body: { message: 'attendance' } })).status,
    409
  )
  await api.request('/auth/logout', { ...user, body: {} })
  release()
  assert.equal((await pending).status, 401)
})
test('message validation and per-session limits prevent excess provider calls', async (t) => {
  const api = await setup(t, { chatLimit: 1 }),
    user = await api.login()
  assert.equal((await api.request('/chat', { ...user, body: { message: '' } })).status, 400)
  await api.request('/chat', { ...user, body: { message: 'grades STAT101' } })
  assert.equal(
    (await api.request('/chat', { ...user, body: { message: 'attendance' } })).status,
    429
  )
  assert.equal(api.plans.length, 1)
})
