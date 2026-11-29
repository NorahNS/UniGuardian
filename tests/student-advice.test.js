import test from 'node:test'
import assert from 'node:assert/strict'
import { openAcademicDatabase } from '../server/database.js'
import { createAcademicService } from '../src/academic/service.js'
import {
  answerAcademicQuestion,
  validatePlan,
  addResponseContext,
  validateGroundedResponse,
} from '../server/assistant.js'
import { createGemini } from '../server/gemini.js'

const question =
  'بناءً على درجاتي في الاختبارات النصفية، وش المادة اللي أحتاج أركز عليها أكثر؟ وليش؟ وعطني ثلاث خطوات عملية أقدر أسويها لتحسين مستواي.'
function fixture(t) {
  const repository = openAcademicDatabase({ path: ':memory:' })
  t.after(() => repository.close())
  const service = createAcademicService({ repository }),
    session = service.login('s2300147', 'Demo@1234')
  return { service, session, repository, catalog: service.chatCatalog(session) }
}
const plan = (intent = 'ranking') => ({
  topics: ['grades', 'assignments'],
  courses: [],
  people: [],
  reuseSelection: false,
  status: 'all',
  offset: 0,
  scenario: [],
  answerIntent: intent,
  limit: 0,
  recommendationCount: 3,
})
const cite = (text, ...sourceIds) => ({ text, sourceIds })
function advice(context) {
  const grade = context.records.find(
    (r) => r.topic === 'grades' && r.kind === 'midterm' && r.courseId === 'STAT101'
  )
  const assignment = context.records.find(
    (r) => r.topic === 'assignments' && r.courseId === 'STAT101'
  )
  return {
    message: '',
    missingInformation: '',
    observations: [
      cite(
        'STAT101 هو الأقل في الاختبارات النصفية: 22/30، أي 73.3%؛ هذه أولوية مقارنة بالمقررات الأخرى وليست حكمًا بالتعثر.',
        grade.sourceId
      ),
      cite('يوجد واجب STAT101 معلق مضى تاريخ تسليمه المسجل.', assignment.sourceId),
    ],
    recommendations: [
      cite(
        'مراجعة ورقة الاختبار النصفي مع عضو هيئة التدريس لتحديد الأخطاء قبل اختيار محاور المراجعة.',
        grade.sourceId
      ),
      cite(
        'التحقق من حالة الواجب المعلق في STAT101 وإنجازه وفق التعليمات المتاحة دون افتراض تمديد الموعد.',
        assignment.sourceId
      ),
      cite(
        'إعادة حل أسئلة الورقة التي ظهر فيها الخطأ ومراجعة التصحيح للتحقق من الفهم.',
        grade.sourceId
      ),
    ],
  }
}
test('exact student advice question answers the lowest midterm and three actions without group-completeness errors', async (t) => {
  const f = fixture(t)
  let captured
  const gemini = {
    plan: async (input) => {
      assert.equal(input.question, question)
      return plan()
    },
    generate: async ({ context }) => {
      captured = context
      return advice(context)
    },
  }
  const result = await answerAcademicQuestion({ ...f, gemini, question })
  assert.equal(result.generation.status, 'success')
  assert.equal(captured.responseRequirements.coverEveryPerson, false)
  assert.equal(captured.responseRequirements.personalizedActions, false)
  assert.equal(captured.responseRequirements.recommendationCount, 3)
  assert.match(result.answer, /STAT101/)
  assert.match(result.answer, /22\/30/)
  assert.match(result.answer, /73\.3/)
  assert.doesNotMatch(result.answer, /لم يكتمل تناول المجموعة/)
  const task = captured.records.find((r) => r.topic === 'assignments' && r.courseId === 'STAT101')
  assert.equal(task.submittedAt, null)
  assert.ok(task.dueDate < captured.dateInRiyadh)
  assert.equal(captured.studentAdvice.comparedCourseCount, 5)
  assert.deepEqual(captured.studentAdvice.lowestCourses, ['STAT101'])
  assert.equal(captured.studentAdvice.lowestMidterms[0].percentage, 73.3)
  assert.equal(captured.studentAdvice.pendingOverdueAssignments[0].sourceId, task.sourceId)
})
test('student ranking/comparison/action intents normalize to self-advice, while faculty protections stay enabled', (t) => {
  const f = fixture(t)
  for (const intent of ['ranking', 'comparison', 'actionPlan', 'studentAdvice']) {
    const result = validatePlan(plan(intent), f.catalog, null, question)
    assert.equal(result.answerIntent, 'studentAdvice')
    assert.equal(result.topics.includes('risk'), false)
    const context = addResponseContext(
      f.service.chatRecords(f.session, result),
      result,
      f.catalog,
      null
    )
    assert.equal(context.responseRequirements.coverEveryPerson, false)
    assert.equal(context.responseRequirements.personalizedActions, false)
  }
  const selfRisk = validatePlan(
    { ...plan('overview'), topics: ['risk'], recommendationCount: 0 },
    f.catalog,
    null,
    'ما مؤشرات المتابعة في سجلي؟'
  )
  const ownContext = addResponseContext(
    f.service.chatRecords(f.session, selfRisk),
    selfRisk,
    f.catalog,
    null
  )
  assert.equal(ownContext.responseRequirements.coverEveryPerson, false)
  assert.deepEqual(ownContext.responseRequirements.requiredPeople, [])
  const faculty = f.service.login('f1001', 'Faculty@2026'),
    catalog = f.service.chatCatalog(faculty)
  const ranked = validatePlan(plan('ranking'), catalog, null, 'رتب الطلاب')
  const context = addResponseContext(f.service.chatRecords(faculty, ranked), ranked, catalog, null)
  assert.equal(context.responseRequirements.coverEveryPerson, true)
  assert.equal(context.responseRequirements.intent, 'ranking')
  assert.throws(
    () => validatePlan(plan('studentAdvice'), catalog, null, question),
    (e) => e.status === 403
  )
})
test('student advice validates three actions, a cited lowest course and an overdue-task action without requiring a person alias', (t) => {
  const f = fixture(t),
    p = validatePlan(plan(), f.catalog, null, question)
  const context = addResponseContext(f.service.chatRecords(f.session, p), p, f.catalog, null),
    response = advice(context)
  assert.doesNotThrow(() => validateGroundedResponse(response, context))
  for (const count of [0, 2, 4])
    assert.throws(
      () =>
        validateGroundedResponse(
          {
            ...response,
            recommendations: Array.from({ length: count }, () => response.recommendations[0]),
          },
          context
        ),
      (e) => e.validationIssue === 'student_recommendation_count'
    )
  assert.throws(
    () =>
      validateGroundedResponse(
        { ...response, observations: response.observations.slice(1) },
        context
      ),
    (e) => e.validationIssue === 'student_focus_missing'
  )
  assert.throws(
    () =>
      validateGroundedResponse(
        {
          ...response,
          recommendations: Array.from({ length: 3 }, () => response.recommendations[0]),
        },
        context
      ),
    (e) => e.validationIssue === 'student_overdue_action_missing'
  )
  assert.throws(
    () =>
      validateGroundedResponse(
        {
          ...response,
          observations: [
            { ...response.observations[0], text: 'STAT101: 29/30' },
            response.observations[1],
          ],
        },
        context
      ),
    (e) => e.category === 'invalid_response'
  )
})
test('lowest-midterm evidence follows SQLite updates and never includes another student', (t) => {
  const f = fixture(t),
    p = validatePlan(plan(), f.catalog, null, question)
  const before = f.repository.load()
  let context = addResponseContext(f.service.chatRecords(f.session, p), p, f.catalog, null)
  assert.deepEqual(f.repository.load(), before, 'Advice retrieval must not change records')
  assert.ok(context.records.filter((r) => r.person).every((r) => r.person === 'P001'))
  f.service.grade(f.service.login('f1001', 'Faculty@2026'), 'GRD001', 29)
  context = addResponseContext(f.service.chatRecords(f.session, p), p, f.catalog, null)
  assert.deepEqual(context.studentAdvice.lowestCourses, ['CS477'])
  assert.equal(context.studentAdvice.lowestMidterms[0].score, 24)
  assert.throws(
    () => validatePlan({ ...plan(), people: ['P002'] }, f.catalog, null, question),
    (e) => e.status === 403
  )
})
test('student advice provider/validation failures remain explicit failures rather than a generic record dump', async (t) => {
  const f = fixture(t)
  for (const generate of [
    async () => {
      throw { status: 429 }
    },
    async ({ context }) => ({ ...advice(context), recommendations: [] }),
  ]) {
    const result = await answerAcademicQuestion({
      ...f,
      question,
      gemini: { plan: async () => plan(), generate },
    })
    assert.notEqual(result.generation.status, 'success')
    assert.match(result.answer, /لم تُنشأ توصيات/)
    assert.doesNotMatch(result.answer, /لم يكتمل تناول المجموعة|22\/30|ENG103|CS477/)
  }
})
test('Gemini receives a student-specific instruction and exact three-step schema, not a per-person group schema', async (t) => {
  const f = fixture(t),
    p = validatePlan(plan(), f.catalog, null, question)
  const context = addResponseContext(f.service.chatRecords(f.session, p), p, f.catalog, null),
    calls = []
  const engine = createGemini({
    client: {
      models: {
        generateContent: async (request) => {
          calls.push(request)
          return {
            text: JSON.stringify(calls.length === 1 ? plan('studentAdvice') : advice(context)),
          }
        },
      },
    },
  })
  await engine.plan({
    question,
    catalog: { role: 'student', courses: f.catalog.courses, capabilities: f.catalog.capabilities },
  })
  await engine.generate({ question, context })
  assert.ok(calls[0].config.responseSchema.properties.answerIntent.enum.includes('studentAdvice'))
  assert.match(calls[1].config.systemInstruction, /STUDENT SELF-ADVICE MODE OVERRIDES/)
  assert.equal(calls[1].config.responseSchema.properties.recommendations.minItems, 3)
  assert.equal(calls[1].config.responseSchema.properties.recommendations.maxItems, 3)
  assert.equal(calls[1].config.responseSchema.properties.personalizedActions, undefined)
})
