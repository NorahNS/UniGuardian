import test from 'node:test'
import assert from 'node:assert/strict'
import { studentData } from '../src/StudentData.js'
import { calculateScenario } from '../src/gpa.js'
import { answerStudent, riyadhDate } from '../src/studentAssistant.js'
const all = (grade) => Object.fromEntries(studentData.courses.map((c) => [c.code, grade]))
const answer = (q) => answerStudent(q, studentData, '2026-11-02')

test('quality points, all A, all F and mixed credit-weighted scenarios', () => {
  const a = calculateScenario(studentData, all('A'))
  assert.equal(a.hours, 15)
  assert.equal(a.qualityPoints, 60)
  assert.equal(a.semesterGPA, 4)
  assert.equal(a.cumulativeGPA, 3.56)
  assert.equal(calculateScenario(studentData, all('F')).cumulativeGPA, 2.76)
  const mixed = calculateScenario(studentData, {
    STAT101: 'A',
    ENG103: 'B+',
    CS477: 'B',
    IT404: 'C',
    IT407: 'F',
  })
  assert.equal(mixed.semesterGPA, 2.5)
  assert.equal(mixed.cumulativeGPA, 3.26)
  const weighted = {
    ...studentData,
    courses: [
      { code: 'X', credits: 1 },
      { code: 'Y', credits: 3 },
    ],
  }
  assert.equal(calculateScenario(weighted, { X: 'A', Y: 'F' }).semesterGPA, 1)
})
test('reject incomplete or invalid grades and preserve records', () => {
  const before = JSON.stringify(studentData)
  assert.throws(() => calculateScenario(studentData, {}))
  assert.throws(() => calculateScenario(studentData, { ...all('A'), CS477: 'A+' }))
  assert.throws(() =>
    calculateScenario(
      { ...studentData, academic: { ...studentData.academic, completedHours: -1 } },
      all('A')
    )
  )
  calculateScenario(studentData, all('B'))
  assert.equal(JSON.stringify(studentData), before)
})
test('Arabic and English answers use recorded attendance and grades', () => {
  assert.match(answer('attendance CS477'), /10\/12.*83.3%.*absent 2/)
  assert.match(answer('حضور CS477'), /10\/12.*83.3٪/)
  assert.match(answer('grades STAT101'), /22\/30/)
  assert.doesNotMatch(answer('grades STAT101'), /27\/30/)
  assert.match(answer('مقرراتي'), /STAT101.*الإحصاء/)
  assert.match(answer('attendance XX999'), /Unknown course/)
})
test('deadlines handle submitted, today, upcoming, overdue and Riyadh rollover', () => {
  assert.equal(riyadhDate(new Date('2026-11-01T21:30:00Z')), '2026-11-02')
  assert.match(answer('upcoming assignments'), /STAT101.*due today/)
  assert.doesNotMatch(answer('upcoming assignments'), /Technical Memo/)
  assert.match(answer('assignments ENG103'), /Submitted/)
  assert.match(answerStudent('assignments STAT101', studentData, '2026-11-03'), /past due date/)
  assert.match(answerStudent('pending assignments', studentData, '2026-11-03'), /STAT101/)
})
test('missing exam dates and final grades are explicitly unavailable', () => {
  assert.match(answer('When is my CS477 exam?'), /Upcoming exam dates are not recorded/)
  assert.match(answer('final grades'), /Final grades and assessment weights are not recorded/)
  assert.match(answer('ما موعد اختبار CS477؟'), /غير متوفر/)
  assert.match(answer('What is my scholarship?'), /Which course or topic would you like help with/)
})
test('uniform text scenarios calculate accurately; mixed assumptions need calculator', () => {
  assert.match(answer('What if I get A in all courses?'), /3.56/)
  assert.match(answer('لو حصلت على A في كل المقررات'), /3.56/)
  assert.match(answer('What if A in all courses except CS477 F?'), /Use the GPA calculator/)
  assert.match(answer('What if all A and B?'), /Use the GPA calculator/)
  assert.match(answer('What if A in STAT101?'), /Use the GPA calculator/)
})
