import test from 'node:test'
import assert from 'node:assert/strict'
import { createAcademicService } from '../src/academic/service.js'
import { retrieveContext, deterministicGpa } from '../server/retrieval.js'
import { renderAcademicAnswer } from '../server/answers.js'
import { createGemini } from '../server/gemini.js'
import { normalizeQuestion } from '../server/language.js'
const today = '2026-11-05'
function facultyData() {
  const service = createAcademicService(),
    session = service.login('f1001', 'Faculty@2026')
  return { service, session, view: service.view(session) }
}
function risk(view, q = 'at risk', previous = null) {
  return retrieveContext(view, q, previous, today)
}
test('Saudi Arabic and Arabic numerals resolve known courses and identifiers correctly', () => {
  const service = createAcademicService(),
    view = service.view(service.login('s2300147', 'Demo@1234'))
  assert.equal(normalizeQuestion('STAT ١٠١'), 'stat101')
  const grades = retrieveContext(view, 'كم جبت بالإحصاء؟', null, today)
  assert.equal(grades.context.facts.grades.records.length, 1)
  assert.equal(grades.context.facts.grades.records[0].midterm.score, 22)
  assert.match(renderAcademicAnswer(grades.context, 'كم جبت بالإحصاء؟'), /22\/30/)
  const a = retrieveContext(view, 'كم غيباتي في CS477؟', null, today)
  assert.equal(a.context.facts.attendance.records[0].absent, 2)
  const f = facultyData()
  assert.equal(
    risk(f.view, 'وش درجة S٢٣٠٠١٤٧ في STAT ١٠١؟').context.facts.grades.records[0].score,
    22
  )
})
test('gender-specific job titles are copied from the authenticated record without guessing from names', () => {
  const service = createAcademicService()
  for (const [id, title] of [
    ['emp2001', 'أخصائية شؤون الطلاب'],
    ['emp2002', 'أخصائي شؤون الطلاب'],
  ]) {
    const view = service.view(service.login(id, 'Affairs@2026'))
    const retrieved = retrieveContext(view, 'وش مسماي الوظيفي؟', null, today)
    assert.equal(retrieved.context.facts.profile.title, title)
    assert.ok(renderAcademicAnswer(retrieved.context, 'وش مسماي الوظيفي؟').includes(title))
  }
})
test('Arabic course names cannot bypass faculty section authorization', () => {
  const { view } = facultyData()
  assert.throws(
    () => risk(view, 'وش درجات سارة في أمن المعلومات؟'),
    (e) => e.status === 403
  )
  const service = createAcademicService(),
    student = service.view(service.login('s2300147', 'Demo@1234'))
  assert.throws(
    () => retrieveContext(student, 'درجات S٢٦٠٠٠٠٢', null, today),
    (e) => e.status === 403
  )
})
test('risk analysis explains recorded evidence and explicitly labels advisory thresholds', () => {
  const { view } = facultyData(),
    r = risk(view),
    a = r.context.facts.analysis
  assert.ok(r.selection.cohortIds.length > 0)
  assert.ok(a.students.every((s) => view.students.some((v) => v.id === s.studentId)))
  assert.ok(
    a.students.every((s) => s.priorityScore === s.evidence.reduce((sum, e) => sum + e.weight, 0))
  )
  assert.match(a.policy.descriptionAr, /ليست سياسة/)
  const text = renderAcademicAnswer(r.context, 'مين الطلاب المتعثرين؟')
  assert.match(text, /مؤشر الأولوية/)
  assert.match(text, /الحضور|النصفي|موعد التسليم/)
  assert.doesNotMatch(text, /سياسة الجامعة تنص/)
})
test('rankings, interventions and pagination retain exactly the previously identified cohort', () => {
  const { view } = facultyData(),
    first = risk(view),
    ranked = risk(view, 'رتبهم من الأكثر خطورة', first.selection)
  assert.deepEqual(ranked.selection.cohortIds, first.selection.cohortIds)
  assert.equal(ranked.context.facts.analysis.reusedCohort, true)
  const plan = risk(view, 'وش تنصح لكل واحد منهم؟', ranked.selection)
  assert.deepEqual(plan.selection.cohortIds, first.selection.cohortIds)
  assert.ok(plan.context.facts.analysis.recommendations.length > 0)
  const next = risk(view, 'البقية', plan.selection)
  assert.deepEqual(next.selection.cohortIds, first.selection.cohortIds)
  assert.equal(next.context.facts.analysis.offset, 8)
  assert.notEqual(
    next.context.facts.analysis.students[0].studentId,
    first.context.facts.analysis.students[0].studentId
  )
})
test('cohorts are reauthorized and a previously empty group never expands to other students', () => {
  const { view } = facultyData(),
    first = risk(view)
  const restricted = { ...view, students: view.students.slice(0, 3) }
  const next = risk(restricted, 'رتبهم', first.selection)
  assert.ok(next.selection.cohortIds.every((id) => restricted.students.some((s) => s.id === id)))
  const empty = risk(view, 'رتبهم', { ...first.selection, cohortIds: [] })
  assert.equal(empty.context.facts.analysis.students.length, 0)
  assert.equal(empty.selection.cohortIds.length, 0)
})
test('Student Affairs analysis excludes faculty grades, submissions and attendance', () => {
  const service = createAcademicService(),
    view = service.view(service.login('emp2001', 'Affairs@2026')),
    r = risk(view)
  assert.ok(
    r.context.facts.analysis.students.every((s) => view.students.some((x) => x.id === s.studentId))
  )
  assert.ok(
    r.context.facts.analysis.students
      .flatMap((s) => s.evidence)
      .every((e) => !['attendance', 'midterm', 'overdue'].includes(e.kind))
  )
  assert.throws(
    () => risk(view, 'رتب الطلاب حسب درجات النصفي'),
    (e) => e.status === 403
  )
  const text = renderAcademicAnswer(r.context, 'مين يحتاج متابعة؟')
  assert.doesNotMatch(text, /تغيب عن موعده|لم يحضر الموعد/)
})
test('missing finals and exam dates are acknowledged without an invented deadline', () => {
  const service = createAcademicService(),
    view = service.view(service.login('s2300147', 'Demo@1234'))
  const r = retrieveContext(view, 'متى اختباري النهائي في CS477؟', null, today)
  const text = renderAcademicAnswer(r.context, 'متى اختباري النهائي؟')
  assert.match(text, /غير مسجلة/)
  assert.doesNotMatch(text, /2026-11-\d\d/)
  assert.equal(deterministicGpa(view, 'What if I get A in all courses?').includes('3.56'), true)
})
const planned = {
  topics: ['grades'],
  courses: ['STAT101'],
  people: [],
  reuseSelection: false,
  status: 'all',
  offset: 0,
  scenario: [],
}
const input = {
  question: 'my grade',
  catalog: { role: 'student', capabilities: ['grades'], courses: [{ code: 'STAT101' }] },
}
test('official SDK performs a semantic query plan followed by evidence-based reasoning', async () => {
  const requests = []
  const output = {
    message: '',
    missingInformation: '',
    observations: [{ text: 'Recorded 22/30', sourceIds: ['grade:1'] }],
    recommendations: [],
  }
  const engine = createGemini({
    client: {
      models: {
        generateContent: async (r) => {
          requests.push(r)
          return { text: JSON.stringify(requests.length === 1 ? planned : output) }
        },
      },
    },
  })
  assert.deepEqual(await engine.plan(input), planned)
  assert.deepEqual(
    await engine.generate({
      question: 'why?',
      context: { records: [{ sourceId: 'grade:1', score: 22, outOf: 30 }] },
      history: [{ role: 'user', text: 'my grade' }],
    }),
    output
  )
  assert.equal(requests.length, 2)
  assert.equal(requests[0].config.httpOptions.retryOptions.attempts, 1)
  assert.match(requests[1].config.systemInstruction, /Never calculate GPA/)
  assert.match(requests[1].contents[0].parts[0].text, /currentAuthorizedContext/)
})
test('RetryInfo cooldown prevents repeated calls and preserves rate-limit status', async () => {
  let calls = 0
  const engine = createGemini({
    client: {
      models: {
        generateContent: async () => {
          calls++
          throw {
            status: 429,
            details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '17s' }],
          }
        },
      },
    },
  })
  await assert.rejects(
    () => engine.plan(input),
    (e) => e.category === 'rate_limited' && e.retryAfter === 17
  )
  await assert.rejects(
    () => engine.plan(input),
    (e) => e.category === 'rate_limited' && e.retryAfter === 17
  )
  assert.equal(calls, 1)
})
test('transient outages receive one bounded retry; authentication errors never retry', async () => {
  let calls = 0
  const engine = createGemini({
    sleep: async () => {},
    client: {
      models: {
        generateContent: async () => {
          if (++calls === 1) throw { status: 503 }
          return { text: JSON.stringify(planned) }
        },
      },
    },
  })
  assert.deepEqual(await engine.plan(input), planned)
  assert.equal(calls, 2)
  calls = 0
  const bad = createGemini({
    client: {
      models: {
        generateContent: async () => {
          calls++
          throw { status: 403 }
        },
      },
    },
  })
  await assert.rejects(
    () => bad.plan(input),
    (e) => e.category === 'credentials_or_access'
  )
  assert.equal(calls, 1)
})
test('invalid JSON, truncated replies and credential echoes are rejected safely', async () => {
  const key = 'unit-test-credential'
  for (const result of [
    { text: 'not JSON' },
    { text: JSON.stringify(planned), candidates: [{ finishReason: 'MAX_TOKENS' }] },
    { text: JSON.stringify({ message: key }) },
  ]) {
    const engine = createGemini({
      apiKey: key,
      client: { models: { generateContent: async () => result } },
    })
    await assert.rejects(
      () => engine.plan(input),
      (e) => e.category === 'invalid_response' && !e.message.includes(key)
    )
  }
})
test('a transient 503 outage never blocks later requests with a provider-wide cooldown', async () => {
  let calls = 0
  const engine = createGemini({
    sleep: async () => {},
    maxRetries: 1,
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
    (e) => e.category === 'provider_unavailable' && e.status === 503 && e.retryAfter === 0
  )
  assert.equal(calls, 2)
  // The next, unrelated request is attempted afresh instead of being short-circuited.
  await assert.rejects(
    () => engine.plan(input),
    (e) => e.category === 'provider_unavailable' && e.status === 503
  )
  assert.equal(calls, 4)
  assert.equal(engine.diagnostics().cooldownSeconds, 0)
})
