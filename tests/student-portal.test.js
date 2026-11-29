import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createAcademicService } from '../src/academic/service.js'
import { openAcademicDatabase } from '../server/database.js'
import { createPortalApp } from '../server/app.js'
import { createGemini } from '../server/gemini.js'
import { messages } from '../server/errors.js'
import { validatePlan } from '../server/assistant.js'
import { fixtureGemini } from './helpers/assistant.js'

function database(t) {
  const repository = openAcademicDatabase({ path: ':memory:' })
  t.after(() => repository.close())
  return { repository, service: createAcademicService({ repository }) }
}

// ---------------------------------------------------------------------------------------------
// Student portal pages: the `portal` block is a read-only projection of the same SQLite tables.
// ---------------------------------------------------------------------------------------------
test('student portal data mirrors the sections table and flags only the student own enrollments', (t) => {
  const { repository, service } = database(t)
  const student = service.login('s2300147', 'Demo@1234')
  const view = service.view(student)
  const snapshot = repository.load()
  assert.equal(view.portal.semester, snapshot.semester)
  assert.equal(view.portal.sections.length, snapshot.sections.length)
  for (const section of snapshot.sections) {
    const shown = view.portal.sections.find((s) => s.id === section.id)
    assert.ok(shown, 'every offered section is listed')
    assert.deepEqual(
      [shown.day, shown.start, shown.end, shown.room, shown.section],
      [section.day, section.start, section.end, section.room, section.name]
    )
    assert.equal(shown.code, section.courseId)
  }
  // The enrolled flags agree with the dashboard course list produced from the same data.
  const own = snapshot.enrollments
    .filter((e) => e.studentId === 'STU001')
    .map((e) => e.sectionId)
    .sort()
  assert.deepEqual(
    view.portal.sections
      .filter((s) => s.enrolled)
      .map((s) => s.id)
      .sort(),
    own
  )
  const enrolledCodes = view.portal.sections
    .filter((s) => s.enrolled)
    .map((s) => s.code)
    .sort()
  assert.deepEqual(enrolledCodes, view.studentData.courses.map((c) => c.code).sort())
  for (const course of view.studentData.courses)
    assert.equal(
      view.portal.sections.find((s) => s.enrolled && s.code === course.code).instructor,
      course.instructor
    )
})

test('portal data is student-only and never carries other students or credentials', (t) => {
  const { service } = database(t)
  const student = service.login('s2300147', 'Demo@1234')
  const view = service.view(student)
  assert.equal(service.view(service.login('f1001', 'Faculty@2026')).portal, undefined)
  assert.equal(service.view(service.login('emp2001', 'Affairs@2026')).portal, undefined)
  const text = JSON.stringify(view.portal)
  for (const other of ['نورة العتيبي', 'عبدالله القحطاني', 'S2600002', 'password', 'Demo@1234'])
    assert.equal(text.includes(other), false, other + ' must not appear')
  for (const section of view.portal.sections)
    assert.deepEqual(Object.keys(section).sort(), [
      'code',
      'credits',
      'day',
      'end',
      'enrolled',
      'id',
      'instructor',
      'name',
      'room',
      'section',
      'semester',
      'start',
    ])
})

test('records written by staff appear in the student data used by the service pages', (t) => {
  const { service } = database(t)
  const faculty = service.login('f1001', 'Faculty@2026')
  const affairs = service.login('emp2001', 'Affairs@2026')
  const student = service.login('s2300147', 'Demo@1234')
  const before = service.view(student)
  const grade = service
    .view(faculty)
    .grades.find((g) => g.kind === 'midterm' && g.enrollmentId === 'ENR001')
  service.grade(faculty, grade.id, 28)
  service.updateStatus(affairs, 'STU001', 'OnLeave')
  const date = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)
  service.scheduleAppointment(affairs, 'STU001', date, '10:15', 'Registration advice')
  const after = service.view(student)
  assert.equal(after.studentData.courses.find((c) => c.code === 'STAT101').midterm.score, 28)
  assert.equal(after.studentData.profile.academicStatus, 'OnLeave')
  assert.ok(after.appointments.some((a) => a.date === date && a.time === '10:15'))
  assert.ok(after.notifications.length > before.notifications.length)
  assert.deepEqual(after.portal, before.portal) // schedules are unaffected by grade/status edits
})

// ---------------------------------------------------------------------------------------------
// Assistant: Gemini output versus fallback must be distinguishable by the client.
// ---------------------------------------------------------------------------------------------
async function server(t, gemini) {
  const { repository, service } = database(t)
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
  const login = async () => {
    const r = await call('/auth/login', { body: { username: 's2300147', password: 'Demo@1234' } })
    return { cookie: r.cookie.split(';')[0], csrf: r.data.csrfToken }
  }
  return { call, login, repository }
}

test('chat responses and stored history label validated model output, cache hits and fallbacks', async (t) => {
  const ok = await server(t, fixtureGemini())
  const user = await ok.login()
  const first = await ok.call('/chat', { ...user, body: { message: 'grades STAT101' } })
  assert.equal(first.data.generation.status, 'success')
  assert.equal(first.data.mode, 'ai')
  assert.equal(first.data.provider, 'gemini')
  const again = await ok.call('/chat', { ...user, body: { message: 'grades STAT101' } })
  assert.equal(again.data.mode, 'cached')
  const restored = await ok.call('/auth/session', user)
  const replies = restored.data.history.filter((m) => m.role === 'assistant')
  assert.deepEqual(
    replies.map((m) => m.mode),
    ['ai', 'cached']
  )
  assert.ok(
    restored.data.history.filter((m) => m.role === 'user').every((m) => m.mode === undefined)
  )

  const down = await server(t, {
    plan: async () => {
      throw { status: 503 }
    },
  })
  const bad = await down.login()
  const failed = await down.call('/chat', { ...bad, body: { message: 'grades STAT101' } })
  assert.equal(failed.data.generation.status, 'provider_unavailable')
  assert.equal(failed.data.mode, 'fallback')
  assert.equal((await down.call('/auth/session', bad)).data.history.at(-1).mode, 'fallback')
})

// ---------------------------------------------------------------------------------------------
// Faculty regression: the model may fill the optional campus field for roles without a campus.
// ---------------------------------------------------------------------------------------------
test('a campus filled in by the model no longer blocks faculty or student plans, but still guards Student Affairs', (t) => {
  const { service } = database(t)
  const plan = (extra = {}) => ({
    topics: ['grades'],
    courses: [],
    people: [],
    reuseSelection: false,
    status: 'all',
    offset: 0,
    scenario: [],
    answerIntent: 'overview',
    limit: 0,
    ...extra,
  })
  const faculty = service.chatCatalog(service.login('f1001', 'Faculty@2026'))
  const cohort = validatePlan(
    plan({
      topics: ['courses', 'grades', 'attendance', 'assignments'],
      answerIntent: 'cohortAssessment',
      cohortScope: 'allAssigned',
      recommendationCount: 3,
      campus: 'Riyadh',
    }),
    faculty,
    null,
    'evaluate my students overall'
  )
  assert.equal(cohort.answerIntent, 'cohortAssessment')
  assert.equal(cohort.campus, undefined)
  const student = service.chatCatalog(service.login('s2300147', 'Demo@1234'))
  assert.equal(validatePlan(plan({ campus: 'Dammam' }), student).campus, undefined)
  const affairs = service.chatCatalog(service.login('emp2001', 'Affairs@2026'))
  const wrong = affairs.campus === 'Dammam' ? 'Riyadh' : 'Dammam'
  assert.throws(
    () => validatePlan(plan({ topics: ['requests'], campus: wrong }), affairs),
    (e) => e.status === 403
  )
  assert.equal(
    validatePlan(plan({ topics: ['requests'], campus: affairs.campus }), affairs).campus,
    affairs.campus
  )
})

// ---------------------------------------------------------------------------------------------
// Provider resilience: transient 503 handling, per-call timeouts and honest messages.
// ---------------------------------------------------------------------------------------------
const planned = {
  topics: ['profile'],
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
const input = {
  question: 'q',
  catalog: { role: 'student', capabilities: ['profile'], courses: [], title: null, campus: null },
}

test('consecutive 503 responses are retried with backoff and a later attempt can succeed', async () => {
  let calls = 0
  const engine = createGemini({
    sleep: async () => {},
    client: {
      models: {
        generateContent: async () => {
          if (++calls < 3) throw { status: 503 }
          return { text: JSON.stringify(planned) }
        },
      },
    },
  })
  assert.deepEqual(await engine.plan(input), planned)
  assert.equal(calls, 3)
})

test('a persistent 503 is reported as provider busy, not as a connection failure', async () => {
  let calls = 0
  const engine = createGemini({
    sleep: async () => {},
    client: {
      models: {
        generateContent: async () => {
          calls++
          throw { status: 503 }
        },
      },
    },
  })
  await assert.rejects(
    () => engine.plan(input),
    (e) => e.category === 'provider_unavailable' && e.message === messages.busy
  )
  assert.equal(calls, 4)
  const network = createGemini({
    sleep: async () => {},
    client: {
      models: {
        generateContent: async () => {
          throw new Error('socket hang up')
        },
      },
    },
  })
  await assert.rejects(
    () => network.plan(input),
    (e) => e.category === 'network' && e.message === messages.network
  )
})

test('planning and generation use separate timeouts so the large generation call has more time', async () => {
  const seen = []
  const engine = createGemini({
    timeoutMs: 7000,
    generateTimeoutMs: 41000,
    client: {
      models: {
        generateContent: async (p) => {
          seen.push(p.config.httpOptions.timeout)
          return {
            text: JSON.stringify({
              ...planned,
              message: '',
              observations: [],
              recommendations: [],
              missingInformation: '',
            }),
          }
        },
      },
    },
  })
  await engine.plan(input)
  await engine.generate({ context: { records: [] }, question: 'q' })
  assert.deepEqual(seen, [7000, 41000])
})
