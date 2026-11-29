import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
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
import { failedCohortQuestion } from './fixtures/cohort-question.js'

const plan = (overrides) => ({
  topics: ['courses', 'grades', 'attendance', 'assignments'],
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
  ...overrides,
})
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'uniguardian-cohort-')),
    path = join(directory, 'academic.sqlite')
  const repository = openAcademicDatabase({ path }),
    service = createAcademicService({ repository }),
    session = service.login('f1001', 'Faculty@2026')
  t.after(() => {
    repository.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const catalog = service.chatCatalog(session)
  const context = () =>
    addResponseContext(service.chatRecords(session, plan()), plan(), catalog, null)
  return { repository, service, session, catalog, context, path }
}
const cite = (text, id) => ({ text, sourceIds: [id] })
function generated(context) {
  const scope = context.records.find((r) => r.sourceId === 'cohort:scope')
  return {
    message: '',
    missingInformation: '',
    observations: [],
    cohortAssessment: {
      overall: cite(
        `يشمل التقييم ${scope.students} من الأسماء المسجلة في المقررات المصرح بها.`,
        'cohort:scope'
      ),
      strengths: [
        cite('توجد جوانب أداء يمكن البناء عليها ضمن النتائج المرصودة.', 'cohort:midterms'),
      ],
      weaknesses: [cite('تحتاج مؤشرات الحضور المنخفض إلى متابعة موجهة.', 'cohort:attendance')],
      commonPatterns: [
        cite(
          'يمكن مقارنة اجتماع مؤشري الحضور والاختبار النصفي دون افتراض علاقة سببية.',
          'cohort:patterns'
        ),
      ],
    },
    recommendations: [
      cite(
        'تنظيم مراجعة جماعية لورقة الاختبار النصفي، ثم التحقق من إنجاز المراجعة.',
        'cohort:midterms'
      ),
      cite('مراجعة انتظام الحضور أسبوعيًا ومقارنة تحديث السجل بالسجل الحالي.', 'cohort:attendance'),
      cite(
        'فرز التسليمات المعلقة وتحديد خطوات إنجاز مناسبة دون افتراض تمديد المواعيد.',
        'cohort:assignments'
      ),
    ],
  }
}
test('exact failed question has cohort mode and recommendation count separate from individual plan/display count', (t) => {
  const f = fixture(t),
    previous = {
      answerIntent: 'actionPlan',
      people: ['P010', 'P012'],
      courses: ['STAT101'],
      groupTotal: 2,
    }
  const next = validatePlan(
    plan({ reuseSelection: true, people: ['P010'], limit: 3 }),
    f.catalog,
    previous,
    failedCohortQuestion
  )
  assert.equal(next.answerIntent, 'cohortAssessment')
  assert.equal(next.recommendationCount, 3)
  assert.equal(next.reuseSelection, false)
  assert.deepEqual(next.people, [])
  assert.equal(next.limit, 0)
  const context = addResponseContext(
    f.service.chatRecords(f.session, next),
    next,
    f.catalog,
    previous
  )
  assert.equal(context.responseRequirements.coverEveryPerson, false)
  assert.equal(context.responseRequirements.personalizedActions, false)
  assert.equal(context.responseRequirements.noIndividualListings, true)
  assert.deepEqual(context.people, [])
})
test('cohort aggregates cover the full authorized population, not a twelve-person sample', (t) => {
  const f = fixture(t),
    view = f.service.view(f.session),
    context = f.context()
  const record = (id) => context.records.find((r) => r.sourceId === 'cohort:' + id)
  assert.ok(view.students.length > 12)
  assert.equal(record('scope').students, view.students.length)
  assert.equal(record('scope').enrollments, view.enrollments.length)
  assert.equal(record('scope').sections, view.sections.length)
  const grades = view.grades.filter((g) => g.kind === 'midterm')
  const round = (n) => Number(n.toFixed(1))
  assert.equal(record('midterms').recorded, grades.length)
  assert.equal(
    record('midterms').meanPercentage,
    round(grades.reduce((n, g) => n + (g.score / g.outOf) * 100, 0) / grades.length)
  )
  assert.equal(
    record('midterms').belowIndicator,
    grades.filter((g) => g.score / g.outOf < 0.6).length
  )
  assert.equal(
    record('attendance').percentage,
    round(
      (view.attendance.reduce((n, a) => n + a.attended, 0) /
        view.attendance.reduce((n, a) => n + a.total, 0)) *
        100
    )
  )
  assert.equal(
    record('assignments').submitted,
    view.submissions.filter((s) => s.submittedAt).length
  )
  assert.equal(
    record('assignments').awaitingGrading,
    view.submissions.filter(
      (s) => s.submittedAt && !view.grades.some((g) => g.submissionId === s.id)
    ).length
  )
  assert.equal(context.coverage.paginated, false)
  assert.equal(context.coverage.partial, false)
  assert.doesNotMatch(
    JSON.stringify(context),
    /Sara Ahmed|S2300147|"person"|"studentId"|"subjectId"/
  )
})
test('faculty/cohort SQL excludes assessments in other instructors sections, including shared students', (t) => {
  const f = fixture(t)
  const context = f.service.chatRecords(f.session, plan({ people: ['P001'] }))
  assert.deepEqual(
    context.records.filter((r) => r.course).map((r) => r.course),
    ['IT404', 'STAT101']
  )
  assert.equal(context.records.find((r) => r.sourceId === 'cohort:scope').enrollments, 2)
  const forbidden = f.service.chatRecords(f.session, plan({ courses: ['ENG103'] }))
  assert.equal(forbidden.records.find((r) => r.sourceId === 'cohort:scope').students, 0)
  const employee = f.service.login('emp2001', 'Affairs@2026')
  assert.throws(
    () => f.service.chatRecords(employee, plan()),
    (e) => e.status === 403
  )
  assert.throws(
    () => validatePlan(plan(), f.service.chatCatalog(employee), null, failedCohortQuestion),
    (e) => e.status === 403
  )
})
test('explicit selected-group cohort scope retains prior subjects without generating person records', (t) => {
  const f = fixture(t),
    previous = { people: ['P010', 'P012'], courses: [], groupTotal: 2 }
  const next = validatePlan(
    plan({ cohortScope: 'selectedGroup', reuseSelection: true }),
    f.catalog,
    previous,
    'قيّم هؤلاء كمجموعة واحدة'
  )
  assert.deepEqual(next.people, previous.people)
  const c = f.service.chatRecords(f.session, next)
  assert.equal(c.records.find((r) => r.sourceId === 'cohort:scope').students, 2)
  assert.ok(c.records.every((r) => !r.person))
})
test('missing midterms, attendance and submission states are disclosed rather than treated as zero results', (t) => {
  const f = fixture(t),
    sql = new DatabaseSync(f.path)
  sql.exec(
    "PRAGMA foreign_keys=ON; DELETE FROM grades WHERE id='GRD001'; DELETE FROM attendance WHERE id='ATT001'; DELETE FROM submissions WHERE id='SUB001';"
  )
  sql.close()
  const context = f.context()
  assert.equal(context.coverage.partial, true)
  assert.equal(context.coverage.missingMidterms, 1)
  assert.equal(context.coverage.missingAttendance, 1)
  assert.equal(context.coverage.missingSubmissionStates, 1)
  const g = context.records.find((r) => r.sourceId === 'cohort:midterms')
  assert.equal(g.expected - g.recorded, 1)
})
test('response validation requires all four assessment sections and exactly three cohort recommendations', (t) => {
  const f = fixture(t),
    context = f.context(),
    response = neutralizeUnverifiedGender(generated(context), context)
  assert.doesNotThrow(() => validateGroundedResponse(response, context))
  for (const count of [0, 2, 4, 16])
    assert.throws(
      () =>
        validateGroundedResponse(
          {
            ...response,
            recommendations: Array.from({ length: count }, () => response.recommendations[0]),
          },
          context
        ),
      (e) => e.validationIssue === 'cohort_recommendation_count'
    )
  assert.throws(
    () =>
      neutralizeUnverifiedGender(
        { ...generated(context), personalizedActions: { P010: {} } },
        context
      ),
    (e) => e.validationIssue === 'cohort_shape'
  )
  assert.throws(
    () =>
      validateGroundedResponse(
        {
          ...response,
          observations: [
            { text: 'P010 يحتاج إلى خطة.', sourceIds: ['cohort:scope'] },
            ...response.observations,
          ],
        },
        context
      ),
    (e) => e.validationIssue === 'cohort_individual_listing'
  )
  assert.throws(
    () =>
      validateGroundedResponse(
        {
          ...response,
          observations: response.observations.filter((o) => o.section !== 'strengths'),
        },
        context
      ),
    (e) => e.validationIssue === 'cohort_sections'
  )
  assert.throws(
    () => validateGroundedResponse({ ...response, message: 'Ø§Ù„' }, context),
    (e) => e.validationIssue === 'malformed_text'
  )
})
test('exact question passes the cohort plan, aggregate evidence and four sections through the existing orchestration', async (t) => {
  const f = fixture(t)
  let captured
  const gemini = {
    plan: async (input) => {
      assert.equal(input.question, failedCohortQuestion)
      return plan()
    },
    generate: async (input) => {
      captured = input.context
      return generated(input.context)
    },
  }
  const result = await answerAcademicQuestion({
    service: f.service,
    session: f.session,
    gemini,
    question: failedCohortQuestion,
    previous: { people: ['P010', 'P012'], groupTotal: 2 },
  })
  assert.equal(result.generation.status, 'success')
  assert.equal(captured.responseRequirements.intent, 'cohortAssessment')
  assert.equal((result.answer.match(/^\d\. /gm) || []).length, 3)
  for (const heading of [
    'التقييم العام',
    'نقاط القوة',
    'نقاط تحتاج إلى تحسين',
    'المشكلات والأنماط المشتركة',
  ])
    assert.ok(result.answer.includes(heading))
  assert.doesNotMatch(result.answer, /جود|دانة|P\d{3}/)
})
test('provider and validation failures never fall back to individual student plans for the cohort request', async (t) => {
  const f = fixture(t)
  for (const engine of [
    {
      plan: async () => {
        throw { status: 429 }
      },
    },
    {
      plan: async () => plan(),
      generate: async () => {
        throw { status: 503 }
      },
    },
    {
      plan: async () => plan(),
      generate: async (input) => ({ ...generated(input.context), recommendations: [] }),
    },
  ]) {
    const result = await answerAcademicQuestion({
      service: f.service,
      session: f.session,
      gemini: engine,
      question: failedCohortQuestion,
    })
    assert.notEqual(result.generation.status, 'success')
    assert.notEqual(result.generation.status, 'cached')
    assert.doesNotMatch(result.answer, /جود|دانة|P\d{3}|مؤشر الأولوية/)
    assert.match(result.answer, /لم يُنشأ/)
  }
})
test('official SDK prompt and schema distinguish whole-cohort recommendations from individual actions', async (t) => {
  const f = fixture(t),
    context = f.context(),
    calls = []
  const engine = createGemini({
    client: {
      models: {
        generateContent: async (request) => {
          calls.push(request)
          return { text: JSON.stringify(calls.length === 1 ? plan() : generated(context)) }
        },
      },
    },
  })
  await engine.plan({
    question: failedCohortQuestion,
    catalog: { role: 'faculty', courses: f.catalog.courses, capabilities: f.catalog.capabilities },
  })
  await engine.generate({ question: failedCohortQuestion, context })
  assert.ok(
    calls[0].config.responseSchema.properties.answerIntent.enum.includes('cohortAssessment')
  )
  assert.match(
    calls[0].config.systemInstruction,
    /Group-level recommendations never imply actionPlan/
  )
  assert.equal(calls[1].config.responseSchema.properties.recommendations.minItems, 3)
  assert.equal(calls[1].config.responseSchema.properties.recommendations.maxItems, 3)
  assert.equal(calls[1].config.responseSchema.properties.observations.maxItems, 0)
  assert.equal(calls[1].config.responseSchema.properties.personalizedActions, undefined)
  assert.match(calls[1].config.systemInstruction, /COHORT MODE OVERRIDES/)
})
