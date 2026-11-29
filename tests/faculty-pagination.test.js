import test from 'node:test'
import assert from 'node:assert/strict'
import { openAcademicDatabase } from '../server/database.js'
import { createAcademicService } from '../src/academic/service.js'
import { answerAcademicQuestion, validatePlan } from '../server/assistant.js'

function fixture(t, login = 'f1001') {
  const repository = openAcademicDatabase({ path: ':memory:' })
  t.after(() => repository.close())
  const service = createAcademicService({ repository }),
    session = service.login(login, 'Faculty@2026')
  return { service, session, catalog: service.chatCatalog(session) }
}
const request = (topic, offset = 0, people = [], reuseSelection = false) => ({
  topics: [topic],
  courses: [],
  people,
  reuseSelection,
  status: 'all',
  offset,
  scenario: [],
  answerIntent: 'overview',
  limit: 0,
})
function engine(topic) {
  const pages = []
  let page = 0
  return {
    pages,
    async plan({ previous }) {
      // Reproduce a planner echoing the previous display page as the next filter.
      return request(topic, page++ * 12, previous?.people || [], !!previous)
    },
    async generate({ context }) {
      const rows = context.records.filter((r) => r.topic === topic)
      pages.push(rows)
      return {
        message: '',
        missingInformation: '',
        recommendations: [],
        observations: rows.map((r) => ({ text: r.person, sourceIds: [r.sourceId] })),
      }
    },
  }
}

test('remaining students returns pages of 12, 12 and 2, not an empty second page', async (t) => {
  const f = fixture(t),
    gemini = engine('students')
  let previous = null
  for (let page = 0; page < 3; page++) {
    const answer = await answerAcademicQuestion({
      ...f,
      gemini,
      previous,
      question: page ? 'بقية الطلاب' : 'اعرض الطلاب',
    })
    assert.equal(answer.generation.status, 'success')
    assert.equal(gemini.pages[page].length, [12, 12, 2][page])
    previous = answer.selection
  }
  const actual = gemini.pages.flat().map((row) => row.person)
  const expected = Object.keys(f.catalog.names).filter((id) => /^P\d{3}$/.test(id))
  assert.equal(new Set(actual).size, actual.length, 'No duplicate people across pages')
  assert.deepEqual(actual, expected, 'No missing or unauthorized people')
})

test('risk pagination preserves ordering and faculty ownership for all three faculty accounts', async (t) => {
  for (const login of ['f1001', 'f1002', 'f1003']) {
    const f = fixture(t, login),
      gemini = engine('risk')
    const expected = Object.keys(f.catalog.names).filter((id) => /^P\d{3}$/.test(id))
    let previous = null
    const totalPages = Math.ceil(expected.length / 12)
    for (let page = 0; page < totalPages; page++) {
      const answer = await answerAcademicQuestion({
        ...f,
        gemini,
        previous,
        question: page ? 'بقية الطلاب' : 'اعرض مؤشرات المتابعة للطلاب',
      })
      assert.equal(answer.generation.status, 'success')
      assert.equal(gemini.pages[page].length, Math.min(12, expected.length - page * 12))
      previous = answer.selection
    }
    const rows = gemini.pages.flat(),
      ids = rows.map((row) => row.person)
    assert.equal(new Set(ids).size, ids.length)
    assert.deepEqual([...ids].sort(), expected.sort())
    for (let index = 1; index < rows.length; index++) {
      assert.ok(rows[index - 1].advisoryScore >= rows[index].advisoryScore)
      if (rows[index - 1].advisoryScore === rows[index].advisoryScore)
        assert.ok(rows[index - 1].person < rows[index].person)
    }
    const pastEnd = await answerAcademicQuestion({
      ...f,
      gemini,
      previous,
      question: 'بقية الطلاب',
    })
    assert.equal(pastEnd.generation.status, 'success')
    assert.equal(gemini.pages.at(-1).length, 0)
  }
})

test('same-page explanations keep current people while explicit subset pagination never expands scope', (t) => {
  const f = fixture(t)
  const currentPeople = ['P010', 'P012']
  const previous = {
    ...request('risk'),
    people: currentPeople,
    paginationPeople: [],
    courses: ['IT404'],
  }
  const explanation = validatePlan(
    request('risk', 0, [], true),
    f.catalog,
    previous,
    'اشرح حالة هؤلاء'
  )
  assert.deepEqual(explanation.people, currentPeople)
  assert.deepEqual(explanation.courses, ['IT404'])
  const subset = Object.keys(f.catalog.names)
    .filter((id) => /^P\d{3}$/.test(id))
    .slice(0, 12)
  const next = validatePlan(
    request('students', 12, [], true),
    f.catalog,
    { ...request('students'), people: subset, paginationPeople: subset },
    'بقية الطلاب'
  )
  assert.deepEqual(next.people, subset)
  assert.equal(
    f.service.chatRecords(f.session, next).records.length,
    0,
    'An exhausted selected subset must not expand to other people'
  )
})
