import test from 'node:test'
import assert from 'node:assert/strict'
import { openAcademicDatabase } from '../server/database.js'
import { createAcademicService } from '../src/academic/service.js'
import { answerAcademicQuestion, anonymize, validatePlan } from '../server/assistant.js'
import { fixtureGemini } from './helpers/assistant.js'

function fixture(t) {
  const repository = openAcademicDatabase({ path: ':memory:' })
  t.after(() => repository.close())
  return createAcademicService({ repository })
}
test('every allowed topic executes a parameterized, role-scoped SQLite query', (t) => {
  const service = fixture(t)
  for (const [id, password] of [
    ['s2300147', 'Demo@1234'],
    ['f1001', 'Faculty@2026'],
    ['emp2001', 'Affairs@2026'],
    ['emp2002', 'Affairs@2026'],
  ]) {
    const session = service.login(id, password),
      catalog = service.chatCatalog(session)
    for (const topic of catalog.capabilities) {
      const context = service.chatRecords(session, {
        topics: [topic],
        people: [],
        courses: [],
        offset: 0,
        status: 'all',
      })
      assert.ok(context.records.every((r) => !r.person || catalog.names[r.person]))
      assert.equal(JSON.stringify(context).includes('password'), false)
      if (catalog.role === 'affairs')
        assert.doesNotMatch(
          JSON.stringify(context),
          /lowestAttendance|lowestMidterm|"score"|"attended"/
        )
    }
  }
})
test('course-specific risk aggregates exclude all other faculty sections', (t) => {
  const service = fixture(t),
    session = service.login('f1001', 'Faculty@2026')
  const plan = {
    topics: ['risk'],
    people: ['P001'],
    courses: ['STAT101'],
    offset: 0,
    status: 'all',
  }
  const r = service.chatRecords(session, plan).records[0]
  assert.equal(r.lowestAttendancePercentage, 91.7)
  assert.equal(r.lowestMidtermPercentage, 73.3)
  assert.equal(r.advisoryScore, 0)
})
test('successful chat and GPA retrieval never load a full academic snapshot', async (t) => {
  const repository = openAcademicDatabase({ path: ':memory:' })
  t.after(() => repository.close())
  let snapshots = 0
  const load = repository.load
  repository.load = () => {
    snapshots++
    return load()
  }
  const service = createAcademicService({ repository })
  snapshots = 0
  const session = service.login('s2300147', 'Demo@1234')
  const answer = await answerAcademicQuestion({
    service,
    session,
    gemini: fixtureGemini(),
    question: 'grades STAT101',
  })
  assert.equal(answer.generation.status, 'success')
  assert.equal(service.chatGpaData(session).academic.completedQualityPoints, 207)
  assert.equal(snapshots, 0)
})
test('Arabic/English first names and identifiers are pseudonymized before external calls', (t) => {
  const service = fixture(t),
    session = service.login('f1001', 'Faculty@2026'),
    catalog = service.chatCatalog(session)
  assert.equal(anonymize('Sara S2300147', catalog), 'P001 P001')
  assert.equal(anonymize('سارة', catalog), 'P001')
  assert.equal(anonymize('ساره', catalog), 'P001')
  assert.equal(anonymize('contact person@example.com', catalog), 'contact [email omitted]')
  const plan = {
    topics: ['grades'],
    people: ['P001'],
    courses: ['STAT101'],
    offset: 0,
    status: 'all',
    scenario: [],
    reuseSelection: false,
  }
  assert.throws(
    () => validatePlan(plan, catalog, null, 'general help'),
    (e) => e.category === 'invalid_response'
  )
  assert.deepEqual(validatePlan(plan, catalog, null, 'help P001').people, ['P001'])
})
test('identical repeated questions reuse a bounded session cache, database revisions invalidate it', async (t) => {
  const service = fixture(t),
    session = service.login('s2300147', 'Demo@1234'),
    cache = new Map()
  let calls = 0
  const gemini = fixtureGemini({ onGenerate: () => calls++ })
  const input = { service, session, gemini, cache, question: 'grades STAT101' }
  const first = await answerAcademicQuestion(input)
  const second = await answerAcademicQuestion({ ...input, previous: first.selection })
  assert.equal(second.generation.status, 'cached')
  assert.equal(calls, 1)
  service.grade(service.login('f1001', 'Faculty@2026'), 'GRD001', 27)
  const updated = await answerAcademicQuestion({ ...input, previous: first.selection })
  assert.equal(updated.generation.status, 'success')
  assert.match(updated.answer, /27\/30/)
  assert.equal(calls, 2)
  for (let i = 0; i < 9; i++)
    await answerAcademicQuestion({
      ...input,
      question: 'grades STAT101 ' + String.fromCharCode(97 + i),
    })
  assert.ok(cache.size <= 6)
})
test('records changed during generation are rejected rather than presented as current facts', async (t) => {
  const service = fixture(t),
    session = service.login('s2300147', 'Demo@1234')
  const gemini = fixtureGemini({
    onGenerate: () => service.grade(service.login('f1001', 'Faculty@2026'), 'GRD001', 26),
  })
  await assert.rejects(
    () => answerAcademicQuestion({ service, session, gemini, question: 'grades STAT101' }),
    (e) => e.status === 409
  )
})
test('personalized recommendations are model-written prose with independently validated evidence', async (t) => {
  const service = fixture(t),
    session = service.login('s2300147', 'Demo@1234'),
    base = fixtureGemini()
  const text = 'Propose reviewing the marked paper together before selecting revision topics.'
  const gemini = {
    ...base,
    generate: async ({ context }) => ({
      message: '',
      missingInformation: '',
      observations: [{ text: 'Recorded score 22/30.', sourceIds: [context.records[0].sourceId] }],
      recommendations: [{ text, sourceIds: [context.records[0].sourceId] }],
    }),
  }
  const answer = await answerAcademicQuestion({
    service,
    session,
    gemini,
    question: 'grades STAT101',
  })
  assert.equal(answer.generation.status, 'success')
  assert.ok(answer.answer.includes(text))
  assert.match(answer.answer, /not official decisions/)
})
