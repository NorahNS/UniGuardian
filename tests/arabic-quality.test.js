import test from 'node:test'
import assert from 'node:assert/strict'
import { openAcademicDatabase } from '../server/database.js'
import { createAcademicService } from '../src/academic/service.js'
import {
  addResponseContext,
  anonymize,
  neutralizeUnverifiedGender,
  validateGroundedResponse,
  validatePlan,
} from '../server/assistant.js'
import { createGemini } from '../server/gemini.js'

const group = ['P010', 'P012', 'P002', 'P003', 'P011', 'P004']
const plan = (overrides = {}) => ({
  topics: ['risk'],
  courses: [],
  people: group,
  reuseSelection: false,
  status: 'all',
  offset: 0,
  scenario: [],
  answerIntent: 'ranking',
  limit: 0,
  ...overrides,
})
function fixture(t) {
  const repository = openAcademicDatabase({ path: ':memory:' })
  t.after(() => repository.close())
  const service = createAcademicService({ repository }),
    session = service.login('f1001', 'Faculty@2026'),
    catalog = service.chatCatalog(session)
  const context = addResponseContext(service.chatRecords(session, plan()), plan(), catalog, null)
  return { service, session, catalog, context }
}
function ranked(context) {
  return {
    message: '',
    missingInformation: '',
    recommendations: [],
    observations: [
      ...context.records
        .filter((r) => r.topic === 'risk')
        .map((r) => ({
          text: `${r.person}: أولوية مشتركة ${r.priorityRank}؛ المؤشرات المسجلة متساوية في مجموع النقاط.`,
          sourceIds: [r.sourceId],
        })),
      {
        text: 'المؤشر مجموع نقاط المتابعة، وليس مقياسًا ذا حد أقصى ثابت. التعادل يعني أولوية مشتركة.',
        sourceIds: ['risk:methodology'],
      },
    ],
  }
}
test('Joud and Dana use bare names when SQLite has no verified student gender', (t) => {
  const { catalog, context } = fixture(t)
  assert.equal(anonymize('جود السبيعي ودانة الشهري', catalog), 'P010 وP012')
  assert.ok(
    context.people
      .filter((p) => ['P010', 'P012'].includes(p.person))
      .every((p) => p.gender === null && p.referenceStyle === 'nameOnly')
  )
  const response = neutralizeUnverifiedGender(
    {
      observations: [{ text: 'الطالب P010 والطالب P012', sourceIds: [] }],
      recommendations: [{ text: 'متابعة الحضور للطالب P010', sourceIds: [] }],
    },
    context
  )
  assert.equal(response.observations[0].text, 'P010 وP012')
  assert.doesNotMatch(response.recommendations[0].text, /للطالب/)
})
test('gender agreement uses verified metadata only, never assumptions from a name', () => {
  const output = neutralizeUnverifiedGender(
    { observations: [{ text: 'الطالب P012 والطلابة P099', sourceIds: [] }], recommendations: [] },
    { people: [{ person: 'P012', gender: 'female' }] }
  )
  assert.match(output.observations[0].text, /الطالبة P012/)
})
test('ranking follow-up cannot silently narrow six previously selected people to four', (t) => {
  const { catalog } = fixture(t),
    previous = { ...plan(), groupTotal: 6 }
  const next = validatePlan(
    plan({ people: group.slice(0, 4), reuseSelection: true, courses: ['STAT101'] }),
    catalog,
    previous,
    'رتبهم جميعًا حسب الأولوية واشرح التعادل'
  )
  assert.deepEqual(next.people, group)
  assert.deepEqual(next.courses, [])
})
test('explicit new person and explicit top-four request retain their intended scope', (t) => {
  const { catalog, service, session } = fixture(t),
    previous = plan()
  assert.deepEqual(
    validatePlan(plan({ people: ['P010'], reuseSelection: true }), catalog, previous, 'تفاصيل P010')
      .people,
    ['P010']
  )
  const next = validatePlan(
    plan({ people: group.slice(0, 4), reuseSelection: true, limit: 4 }),
    catalog,
    previous,
    'رتبهم واذكر أول أربعة فقط'
  )
  const context = addResponseContext(service.chatRecords(session, next), next, catalog, previous)
  assert.equal(context.responseRequirements.requiredPeople.length, 4)
  assert.equal(context.coverage.unshownCount, 2)
  assert.equal(context.coverage.availablePeople.length, 6)
})
test('a four-person answer is rejected instead of being presented as a complete six-person ranking', (t) => {
  const { context } = fixture(t),
    response = ranked(context)
  assert.doesNotThrow(() => validateGroundedResponse(response, context))
  assert.throws(
    () =>
      validateGroundedResponse(
        { ...response, observations: response.observations.slice(0, 4) },
        context
      ),
    (e) => e.category === 'incomplete_response'
  )
  assert.throws(
    () =>
      validateGroundedResponse(
        {
          ...response,
          observations: response.observations.filter(
            (o) => !o.sourceIds.includes('risk:methodology')
          ),
        },
        context
      ),
    (e) => e.category === 'incomplete_response'
  )
})
test('individual action plans need a cited practical recommendation for each selected person', (t) => {
  const { context } = fixture(t)
  context.responseRequirements.personalizedActions = true
  context.responseRequirements.intent = 'actionPlan'
  const recommendations = context.records
    .filter((r) => r.topic === 'risk')
    .map((r) => ({
      text: `${r.person}: مراجعة المؤشر الوارد في السجل وتحديد خطوة متابعة مناسبة، ثم مراجعة السجل بعد المتابعة.`,
      sourceIds: [r.sourceId],
    }))
  const response = { message: '', missingInformation: '', observations: [], recommendations }
  assert.doesNotThrow(() => validateGroundedResponse(response, context))
  assert.throws(
    () =>
      validateGroundedResponse(
        { ...response, recommendations: recommendations.slice(0, 4) },
        context
      ),
    (e) => e.category === 'incomplete_response'
  )
})
test('structured per-person actions prevent the observed P002 evidence being attributed to Joud/P010', (t) => {
  const { context } = fixture(t)
  context.responseRequirements.personalizedActions = true
  context.responseRequirements.intent = 'actionPlan'
  const personalizedActions = Object.fromEntries(
    context.responseRequirements.requiredPeople.map((person) => [
      person,
      {
        action: 'مراجعة سجل الحضور.',
        reason: 'لتحديد نمط الغياب المثبت في السجل.',
        followUp: 'مقارنة سجل الحضور بعد المتابعة.',
        sourceIds: [context.records.find((r) => r.person === person).sourceId],
      },
    ])
  )
  const response = {
    message: '',
    missingInformation: '',
    observations: [],
    recommendations: [],
    personalizedActions,
  }
  const converted = neutralizeUnverifiedGender(response, context)
  assert.equal(converted.recommendations.length, 6)
  assert.match(converted.recommendations[0].text, /؛ السبب: .*؛ المتابعة:/)
  assert.doesNotThrow(() => validateGroundedResponse(converted, context))
  assert.deepEqual(context.responseRequirements.focusByPerson.P010, [
    'recordedProbation',
    'attendance',
  ])
  personalizedActions.P010.focus = 'midterm'
  assert.throws(
    () => neutralizeUnverifiedGender(response, context),
    (e) => e.validationIssue === 'unsupported_action_focus'
  )
  personalizedActions.P010.focus = 'attendance'
  personalizedActions.P002.reason = 'مراجعة سجل P002 لتحديد نمط الغياب المثبت.'
  assert.doesNotThrow(() =>
    validateGroundedResponse(neutralizeUnverifiedGender(response, context), context)
  )
  personalizedActions.P002.reason = 'مراجعة سجل P010 بدلًا من السجل المحدد.'
  assert.throws(
    () => neutralizeUnverifiedGender(response, context),
    (e) => e.validationIssue === 'cross_person_reference'
  )
  personalizedActions.P002.reason = 'مراجعة السجل المحدد.'
  personalizedActions.P002.sourceIds = [context.records.find((r) => r.person === 'P010').sourceId]
  assert.throws(
    () => validateGroundedResponse(neutralizeUnverifiedGender(response, context), context),
    (e) => e.category === 'incomplete_response'
  )
})
test('risk score six is an exact sum, not a fixed-scale rating; ties share priority', (t) => {
  const { context } = fixture(t),
    rows = context.records.filter((r) => r.topic === 'risk')
  for (const row of rows)
    assert.equal(
      row.indicators.reduce((n, i) => n + i.points, 0),
      row.advisoryScore
    )
  const six = rows.filter((r) => r.advisoryScore === 6)
  assert.ok(six.length >= 2)
  assert.equal(new Set(six.map((r) => r.priorityRank)).size, 1)
  assert.ok(six.every((r) => r.tiedCount === six.length))
  assert.match(context.advisoryPolicy.scale, /no fixed maximum/)
  assert.match(context.advisoryPolicy.tieRule, /display order only/)
  assert.deepEqual(context.advisoryPolicy.weights, {
    recordedProbation: 3,
    attendance: 3,
    midterm: 3,
  })
})
test('administrative scoring breakdown excludes assessment data and matches unchanged SQL totals', (t) => {
  const { service } = fixture(t),
    session = service.login('emp2001', 'Affairs@2026')
  const context = service.chatRecords(session, plan({ people: [] }))
  for (const row of context.records)
    assert.equal(
      row.indicators.reduce((n, i) => n + i.points, 0),
      row.advisoryScore
    )
  assert.doesNotMatch(JSON.stringify(context), /lowestAttendance|lowestMidterm|"score"|"attended"/)
})
test('incomplete retrieval explicitly identifies missing people and preserves the original group size', (t) => {
  const { catalog } = fixture(t),
    partial = {
      records: [{ topic: 'grades', sourceId: 'g1', person: group[0] }],
      pages: [{ topic: 'grades', total: 12, returned: 1 }],
    }
  addResponseContext(partial, plan({ topics: ['grades'], reuseSelection: true }), catalog, {
    groupTotal: 9,
  })
  assert.equal(partial.coverage.partial, true)
  assert.equal(partial.coverage.total, 9)
  assert.deepEqual(partial.coverage.missingPeople, group.slice(1))
})
test('Gemini prompts remove arbitrary four-person caps and demand neutral Arabic and complete evidence-linked plans', async (t) => {
  const { context } = fixture(t),
    requests = []
  const gemini = createGemini({
    client: {
      models: {
        generateContent: async (r) => {
          requests.push(r)
          return { text: JSON.stringify(ranked(context)) }
        },
      },
    },
  })
  await gemini.generate({ question: 'رتبهم جميعًا واشرح التعادل', context })
  const request = requests[0]
  assert.match(request.config.systemInstruction, /Names do not verify gender/)
  assert.match(request.config.systemInstruction, /EVERY requiredPeople/)
  assert.match(request.config.systemInstruction, /equal scores share priority/)
  assert.doesNotMatch(
    request.config.systemInstruction,
    /At most six observations and four recommendations/
  )
  assert.ok(request.config.maxOutputTokens > 1800)
})
