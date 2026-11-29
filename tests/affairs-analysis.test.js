import test from 'node:test'
import assert from 'node:assert/strict'
import { openAcademicDatabase } from '../server/database.js'
import { createAcademicService } from '../src/academic/service.js'
import { createGemini } from '../server/gemini.js'
import {
  answerAcademicQuestion,
  validatePlan,
  addResponseContext,
  neutralizeUnverifiedGender,
  validateGroundedResponse,
} from '../server/assistant.js'

export const affairsQuestion =
  'حلل الطلبات الطلابية في مركز الدمام، وحدد أكثر أنواع الطلبات تكرارًا، واقترح ثلاث توصيات لتحسين سرعة معالجتها.'
const plan = (overrides) => ({
  topics: ['requests'],
  courses: [],
  people: [],
  reuseSelection: false,
  status: 'all',
  offset: 0,
  scenario: [],
  answerIntent: 'cohortAssessment',
  cohortScope: 'allAssigned',
  recommendationCount: 3,
  limit: 0,
  campus: 'Dammam',
  ...overrides,
})
function fixture(t, login = 'emp2001') {
  const repository = openAcademicDatabase({ path: ':memory:' }),
    service = createAcademicService({ repository }),
    session = service.login(login, 'Affairs@2026')
  t.after(() => repository.close())
  return { service, session, catalog: service.chatCatalog(session) }
}
function generated(context) {
  const record = context.records[0],
    cite = (text) => ({ text, sourceIds: [record.sourceId] })
  return {
    message: '',
    missingInformation: '',
    observations: [],
    cohortAssessment: {
      overall: cite(`إجمالي الطلبات: ${record.requests}، عدد الطلبة: ${record.students}.`),
      strengths: [cite('يتيح تصنيف الطلبات وحالاتها تنظيم المتابعة دون استنتاج سرعة الإنجاز.')],
      weaknesses: [cite('لا تتوفر مقاييس مدة المعالجة لتقييم سرعة الإنجاز.')],
      commonPatterns: [
        cite(
          [...record.categories, ...record.statuses]
            .map((r) => `${r.label}: ${r.count}`)
            .join('، ') || 'لا توجد طلبات مسجلة ضمن النطاق المحدد.'
        ),
      ],
    },
    recommendations: [
      cite('فرز قائمة الطلبات حسب الأنواع الأكثر تكرارًا وتخصيص مراجعة دورية لها.'),
      cite('إعداد قائمة تحقق للمرفقات المطلوبة لكل نوع ومراجعة اكتمالها قبل الإحالة.'),
      cite('مراجعة الطلبات المعلقة دوريًا وتوثيق الخطوة التالية لكل طلب.'),
    ],
  }
}
test('campus request aggregates match authorized SQLite records, without pagination or personal data', (t) => {
  for (const login of ['emp2001', 'emp2002']) {
    const f = fixture(t, login),
      p = validatePlan(plan({ campus: f.catalog.campus }), f.catalog, null, affairsQuestion)
    const context = addResponseContext(f.service.chatRecords(f.session, p), p, f.catalog),
      view = f.service.view(f.session),
      r = context.records[0]
    assert.equal(r.requests, view.requests.length)
    for (const row of r.categories)
      assert.equal(row.count, view.requests.filter((v) => v.kind === row.category).length)
    for (const row of r.statuses)
      assert.equal(row.count, view.requests.filter((v) => v.status === row.category).length)
    assert.equal(r.campus, f.catalog.campus)
    assert.deepEqual(
      r.mostFrequent,
      r.categories.filter((v) => v.count === r.categories[0]?.count)
    )
    assert.equal(context.coverage.paginated, false)
    assert.doesNotMatch(JSON.stringify(context), /"person"|"studentId"|"description"|@/)
    assert.doesNotThrow(() =>
      validateGroundedResponse(neutralizeUnverifiedGender(generated(context), context), context)
    )
  }
})

test('administrative analysis requires every dynamic category/status pair, not merely allowed numbers', (t) => {
  const f = fixture(t),
    p = plan(),
    context = addResponseContext(f.service.chatRecords(f.session, p), p, f.catalog)
  const valid = () => neutralizeUnverifiedGender(generated(context), context)
  assert.doesNotThrow(() => validateGroundedResponse(valid(), context))
  for (const row of [...context.records[0].categories, ...context.records[0].statuses]) {
    const result = valid()
    result.observations = result.observations.map((o) => ({
      ...o,
      text: o.text.replace(`${row.label}: ${row.count}`, ''),
    }))
    assert.throws(
      () => validateGroundedResponse(result, context),
      (e) => e.validationIssue === 'request_statistics_incomplete'
    )
  }
  const switched = valid(),
    statuses = context.records[0].statuses
  switched.observations = switched.observations.map((o) => ({
    ...o,
    text: o.text.replace(
      `${statuses[0].label}: ${statuses[0].count}`,
      `${statuses[0].label}: ${statuses[1].count}`
    ),
  }))
  assert.throws(
    () => validateGroundedResponse(switched, context),
    (e) => e.validationIssue === 'request_statistics_incomplete'
  )
  const uncited = valid()
  uncited.recommendations[0].sourceIds = []
  assert.throws(
    () => validateGroundedResponse(uncited, context),
    (e) => e.validationIssue === 'request_action_evidence_missing'
  )
})

test('completeness follows changed aggregate values and filtered statuses, including empty scopes', (t) => {
  const f = fixture(t)
  for (const overrides of [
    { status: 'pending' },
    { people: ['P001'], cohortScope: 'selectedGroup' },
  ]) {
    const p = plan(overrides),
      context = addResponseContext(f.service.chatRecords(f.session, p), p, f.catalog)
    assert.doesNotThrow(() =>
      validateGroundedResponse(neutralizeUnverifiedGender(generated(context), context), context)
    )
  }
  const p = plan(),
    context = addResponseContext(f.service.chatRecords(f.session, p), p, f.catalog)
  // Synthetic authorized context isolates the validation contract from any seed counts.
  context.records[0] = {
    ...context.records[0],
    requests: 37,
    students: 28,
    categories: [{ category: 'excuse', label: 'عذر غياب', count: 37 }],
    statuses: [{ category: 'pending', label: 'قيد المراجعة', count: 37 }],
  }
  assert.doesNotThrow(() =>
    validateGroundedResponse(neutralizeUnverifiedGender(generated(context), context), context)
  )
})

test('an AI omission of approved/rejected counts is completed from SQL without an extra generation call', async (t) => {
  const f = fixture(t)
  let calls = 0
  const result = await answerAcademicQuestion({
    service: f.service,
    session: f.session,
    question: affairsQuestion,
    gemini: {
      plan: async () => plan(),
      generate: async ({ context }) => {
        calls++
        const r = generated(context)
        r.cohortAssessment.commonPatterns[0].text =
          'تتساوى الأنواع الأكثر تكرارًا؛ لا يثبت ذلك سرعة المعالجة.'
        return r
      },
    },
  })
  assert.equal(result.generation.status, 'success')
  const p = plan(),
    summary = f.service.chatRecords(f.session, p).records[0]
  for (const row of [...summary.categories, ...summary.statuses])
    assert.ok(result.answer.includes(`${row.label}: ${row.count}`))
  assert.equal(calls, 1)
  assert.equal((result.answer.match(/^\d\. /gm) || []).length, 3)
})

test('request count comparisons accept verified count/total pairs and reject unsupported denominators', (t) => {
  const f = fixture(t),
    p = plan(),
    context = addResponseContext(f.service.chatRecords(f.session, p), p, f.catalog),
    r = context.records[0]
  const valid = generated(context)
  valid.cohortAssessment.weaknesses[0].text = `قيد المراجعة ${r.statuses[0].count} من ${r.requests} طلبات.`
  assert.doesNotThrow(() =>
    validateGroundedResponse(neutralizeUnverifiedGender(valid, context), context)
  )
  valid.cohortAssessment.weaknesses[0].text = `قيد المراجعة ${r.statuses[0].count} من ${r.statuses[1].count} طلبات.`
  assert.throws(
    () => validateGroundedResponse(neutralizeUnverifiedGender(valid, context), context),
    (e) => e.validationIssue === 'unsupported_ratio'
  )
})
test('exact Arabic question, paraphrases and follow-up retain aggregate scope and three recommendations', async (t) => {
  const f = fixture(t)
  let previous = null
  const questions = [
    affairsQuestion,
    'وش أكثر أنواع الطلبات عندنا بالدمام؟ وكيف نحسن التعامل معها؟',
    'رتب هالأنواع حسب تكرارها، واقترح ثلاث خطوات للفريق',
  ]
  for (const question of questions) {
    const response = await answerAcademicQuestion({
      service: f.service,
      session: f.session,
      question,
      previous,
      history: previous ? [{ role: 'user', text: questions[0] }] : [],
      gemini: {
        plan: async ({ catalog, previous: prior }) => {
          assert.equal(catalog.campus, 'Dammam')
          if (previous) assert.ok(prior)
          return plan({ reuseSelection: !!previous })
        },
        generate: async ({ context }) => {
          assert.equal(context.responseRequirements.coverEveryPerson, false)
          assert.equal(context.records[0].campus, 'Dammam')
          return generated(context)
        },
      },
    })
    assert.equal(response.generation.status, 'success')
    assert.equal((response.answer.match(/^\d\. /gm) || []).length, 3)
    assert.doesNotMatch(response.answer, /الدرجات النهائية|لا يمكن عرض|P\d{3}/)
    previous = response.selection
  }
})
test('campus and role boundaries remain enforced at both plan and SQL layers', (t) => {
  const f = fixture(t)
  assert.throws(
    () => validatePlan(plan({ campus: 'Riyadh' }), f.catalog),
    (e) => e.status === 403
  )
  assert.throws(
    () => f.service.chatRecords(f.session, plan({ campus: 'Riyadh' })),
    (e) => e.status === 403
  )
  assert.throws(
    () => validatePlan(plan({ topics: ['grades'] }), f.catalog),
    (e) => e.status === 403
  )
  assert.throws(
    () => f.service.chatRecords(f.session, plan({ topics: ['attendance'] })),
    (e) => e.status === 403
  )
  const student = f.service.login('s2300147', 'Demo@1234')
  assert.throws(
    () => validatePlan(plan({ campus: '' }), f.service.chatCatalog(student)),
    (e) => e.status === 403
  )
  assert.throws(
    () => f.service.chatRecords(student, plan({ campus: '' })),
    (e) => e.status === 403
  )
  const other = f.service.login('emp2002', 'Affairs@2026'),
    otherCatalog = f.service.chatCatalog(other)
  const otherPerson = Object.keys(otherCatalog.names).find(
    (id) => /^P\d{3}$/.test(id) && !f.catalog.names[id]
  )
  assert.ok(otherPerson)
  assert.throws(
    () => validatePlan(plan({ people: [otherPerson], cohortScope: 'selectedGroup' }), f.catalog),
    (e) => e.status === 403
  )
  const isolated = f.service.chatRecords(
    f.session,
    plan({ people: [otherPerson], cohortScope: 'selectedGroup' })
  )
  assert.equal(isolated.records[0].requests, 0)
  assert.deepEqual(isolated.records[0].categories, [])
  assert.deepEqual(isolated.records[0].mostFrequent, [])
})
test('request status narrowing and empty coverage use actual records; invalid output does not dump records', async (t) => {
  const f = fixture(t),
    p = plan({ status: 'pending' })
  const c = f.service.chatRecords(f.session, p)
  assert.equal(
    c.records[0].requests,
    f.service.view(f.session).requests.filter((r) => r.status === 'pending').length
  )
  const response = await answerAcademicQuestion({
    service: f.service,
    session: f.session,
    question: affairsQuestion,
    gemini: {
      plan: async () => plan(),
      generate: async ({ context }) => ({ ...generated(context), recommendations: [] }),
    },
  })
  assert.equal(response.generation.status, 'invalid_response')
  assert.doesNotMatch(response.answer, /P\d{3}|الدرجات النهائية/)
})

test('Gemini planning schema uses nonempty campus enums and role-specific request instructions', async (t) => {
  const f = fixture(t)
  let request
  const engine = createGemini({
    client: {
      models: {
        generateContent: async (input) => {
          request = input
          return { text: JSON.stringify(plan()) }
        },
      },
    },
  })
  await engine.plan({ question: affairsQuestion, catalog: f.catalog })
  assert.deepEqual(request.config.responseSchema.properties.campus.enum, ['Dammam', 'Riyadh'])
  assert.match(request.config.systemInstruction, /ADMINISTRATIVE REQUEST ANALYSIS/)
  assert.match(request.config.systemInstruction, /never silently substitute/)
})
