import test from 'node:test'
import assert from 'node:assert/strict'
import { createAcademicSeed } from '../src/academic/seed.js'
import { validateAcademicData } from '../src/academic/validate.js'
import { createAcademicService, STORAGE_KEY } from '../src/academic/service.js'
import { answerStaff } from '../src/academic/staffAssistant.js'
import { studentData } from '../src/StudentData.js'

const clock = () => '2026-11-02T09:00:00Z'
const make = (options) => createAcademicService({ now: clock, ...options })
const login = (s, id = 's2300147', password = 'Demo@1234') => s.login(id, password)
const faculty = (s) => login(s, 'f1001', 'Faculty@2026')
const affairs = (s) => login(s, 'emp2001', 'Affairs@2026')

test('seed is deterministic with exact counts and valid foreign keys', () => {
  const db = createAcademicSeed()
  assert.deepEqual(db, createAcademicSeed())
  for (const [key, count] of Object.entries({
    students: 30,
    faculty: 3,
    employees: 2,
    courses: 6,
    sections: 8,
    users: 35,
  }))
    assert.equal(db[key].length, count)
  assert.equal(validateAcademicData(db), true)
  assert.equal(db.enrollments.filter((e) => e.studentId === 'STU001').length, 5)
})
test('validator rejects dangling links, duplicate IDs, invalid grades and cross-section submissions', () => {
  for (const mutate of [
    (d) => {
      d.sections[0].facultyId = 'absent'
    },
    (d) => {
      d.students[1].id = d.students[0].id
    },
    (d) => {
      d.grades[0].score = 31
    },
    (d) => {
      d.submissions[0].assignmentId = 'ASN002'
    },
    (d) => {
      d.requests[0].studentId = 'absent'
    },
    (d) => {
      d.appointments[0].employeeId = 'EMP002'
    },
    (d) => {
      d.notifications[0].userId = 'absent'
    },
    (d) => {
      d.audit[0].targetId = 'absent'
    },
    (d) => {
      d.grades = d.grades.filter((g) => g.id !== 'GRD001')
    },
    (d) => {
      d.attendance.shift()
    },
    (d) => {
      d.submissions[0].assignmentId = 'missing'
      d.submissions[0].enrollmentId = 'missing'
    },
  ]) {
    const db = createAcademicSeed()
    mutate(db)
    assert.throws(() => validateAcademicData(db))
  }
})
test('all seeded accounts authenticate to their intended roles; Sara baseline is preserved', () => {
  const service = make()
  for (const u of createAcademicSeed().users)
    assert.equal(service.login(u.login, u.password).role, u.role)
  assert.deepEqual(service.view(login(service)).studentData, studentData)
  assert.equal(login(service, ' S2300147 ').role, 'student')
  assert.equal(login(service, 'student.demo').userId, 'USR001')
  assert.throws(() => login(service, 'f1001', 'wrong'))
  assert.throws(() => login(service, 's2300147', 'Faculty@2026'))
})
test('forged, copied, mutated and revoked sessions cannot access service records', () => {
  const s = make(),
    session = faculty(s)
  assert.throws(() => s.view({ ...session }))
  assert.throws(() => s.view({ userId: 'USR034', role: 'affairs' }))
  assert.throws(() => s.view(null))
  assert.throws(() => {
    session.role = 'affairs'
  })
  s.logout(session)
  assert.throws(() => s.view(session))
  assert.throws(() => s.grade(session, 'GRD001', 30))
})
test('students cannot access classmates, staff grades or administrative writes', () => {
  const s = make(),
    session = login(s),
    v = s.view(session)
  assert.equal(v.students, undefined)
  assert.equal(v.users, undefined)
  assert.equal(v.grades, undefined)
  assert.ok(v.requests.every((r) => r.studentId === 'STU001' && !Object.hasOwn(r, 'adminNote')))
  assert.throws(() => s.readRecord(session, 'students', 'STU002'))
  assert.throws(() => s.grade(session, 'GRD001', 30))
  assert.throws(() => s.updateStatus(session, 'STU001', 'OnLeave'))
  assert.throws(() => s.decideRequest(session, 'REQ001', 'approved'))
  assert.throws(() => s.scheduleAppointment(session, 'STU001', '2026-11-20', '13:00', 'إرشاد'))
  assert.match(s.askStudent(session, 'grades S2600002'), /صلاحيات/)
})
test('faculty reads and writes are restricted to their own sections, even for shared students', () => {
  const s = make(),
    session = faculty(s),
    v = s.view(session),
    db = createAcademicSeed()
  assert.ok(v.sections.every((sec) => sec.facultyId === 'FAC001'))
  assert.equal(v.appointments, undefined)
  assert.equal(v.students[0].academic, undefined)
  assert.ok(v.requests.every((r) => !Object.hasOwn(r, 'adminNote')))
  const outside = db.enrollments.find(
    (e) => !v.sections.some((sec) => sec.id === e.sectionId) && e.studentId === 'STU001'
  )
  const grade = db.grades.find((g) => g.enrollmentId === outside.id)
  const attendance = db.attendance.find((a) => a.enrollmentId === outside.id)
  const sub = db.submissions.find((a) => a.enrollmentId === outside.id)
  assert.throws(() => s.readRecord(session, 'grades', grade.id))
  assert.throws(() => s.grade(session, grade.id, 25))
  assert.throws(() => s.updateAttendance(session, attendance.id, 11))
  assert.throws(() => s.gradeSubmission(session, sub.id, 18))
  assert.throws(() => s.updateStatus(session, 'STU001', 'Active'))
})
test('administrative access is center-scoped and excludes assessment records', () => {
  const s = make(),
    a = affairs(s),
    b = login(s, 'emp2002', 'Affairs@2026'),
    v = s.view(a)
  assert.equal(v.students.length, 15)
  assert.ok(v.students.every((st) => st.profile.learningCenter === 'Dammam'))
  assert.equal(s.view(b).students.length, 15)
  assert.equal(v.grades, undefined)
  assert.equal(v.submissions, undefined)
  assert.throws(() => s.updateStatus(a, 'STU016', 'OnLeave'))
  assert.throws(() => s.readRecord(a, 'requests', 'REQ016'))
  assert.throws(() => s.grade(a, 'GRD001', 10))
  assert.throws(() => s.readRecord(a, 'users', 'USR001'))
  assert.throws(() => s.updateAppointment(a, s.view(b).appointments[0].id, 'cancelled'))
})
test('grade and attendance updates propagate to student, assistant, audit and notification views', () => {
  const s = make(),
    f = faculty(s),
    student = login(s),
    before = s.view(student)
  const v = s.view(f),
    enr = v.enrollments.find((e) => e.studentId === 'STU001' && e.sectionId === 'SEC001')
  const g = v.grades.find((g) => g.enrollmentId === enr.id),
    a = v.attendance.find((a) => a.enrollmentId === enr.id)
  s.grade(f, g.id, 29)
  s.updateAttendance(f, a.id, 12)
  const after = s.view(student)
  assert.equal(after.studentData.courses[0].midterm.score, 29)
  assert.equal(after.studentData.courses[0].attendance.attended, 12)
  assert.deepEqual(after.studentData.academic, before.studentData.academic)
  assert.match(s.askStudent(student, 'grades STAT101'), /29\/30/)
  assert.match(s.askStudent(student, 'attendance STAT101'), /12\/12/)
  assert.equal(after.notifications.length, before.notifications.length + 2)
  assert.equal(s.view(f).audit.length, 2)
})
test('submission grading is validated and immediately reflected in student assignment results', () => {
  const s = make(),
    f = login(s, 'f1002', 'Faculty@2026'),
    st = login(s),
    v = s.view(f)
  const enr = v.enrollments.find((e) => e.studentId === 'STU001' && e.sectionId === 'SEC002')
  const sub = v.submissions.find((x) => x.enrollmentId === enr.id)
  assert.throws(() => s.gradeSubmission(f, sub.id, 21))
  s.gradeSubmission(f, sub.id, 18)
  assert.equal(
    s.view(st).studentData.courses.find((c) => c.code === 'ENG103').assignments[0].score,
    18
  )
  assert.match(s.askStudent(st, 'grades ENG103'), /18\/20/)
  assert.ok(s.view(f).grades.some((g) => g.submissionId === sub.id && g.score === 18))
  const unsubmitted = s.view(f).submissions.find((sub) => !sub.submittedAt)
  assert.throws(() => s.gradeSubmission(f, unsubmitted.id, 10))
})
test('invalid mutations leave data, notifications, audit and revision unchanged', () => {
  const s = make(),
    f = faculty(s),
    v = s.view(f),
    version = s.getVersion()
  const g = v.grades.find((g) => g.kind === 'midterm')
  for (const score of [NaN, Infinity, -1, 31, '20']) assert.throws(() => s.grade(f, g.id, score))
  assert.throws(() => s.updateAttendance(f, v.attendance[0].id, 12.5))
  assert.throws(() => s.updateAttendance(f, v.attendance[0].id, 13))
  assert.deepEqual(s.view(f), v)
  assert.equal(s.getVersion(), version)
})
test('request decisions are linked across roles, reject duplicate processing and hide internal notes', () => {
  const s = make(),
    a = affairs(s),
    f = login(s, 'f1002', 'Faculty@2026'),
    st = login(s, 's2600002', 'Student@2026')
  assert.equal(s.readRecord(f, 'requests', 'REQ002').status, 'pending')
  assert.throws(() => s.decideRequest(a, 'REQ002', 'rejected', ''))
  s.decideRequest(f, 'REQ002', 'approved', 'تم التحقق من الرصد.')
  assert.equal(s.readRecord(a, 'requests', 'REQ002').status, 'approved')
  assert.equal(s.readRecord(st, 'requests', 'REQ002').status, 'approved')
  assert.equal(s.readRecord(st, 'requests', 'REQ002').decisionNote, 'تم التحقق من الرصد.')
  assert.throws(() => s.decideRequest(a, 'REQ002', 'rejected', 'متأخر'))
  assert.ok(s.view(st).notifications.some((n) => n.text.includes('قبول')))
  assert.ok(s.view(a).audit.some((a) => a.targetId === 'REQ002' && a.actorUserId === 'USR032'))
})
test('administrative status tracking updates the linked student profile without changing grades', () => {
  const s = make(),
    a = affairs(s),
    st = login(s),
    before = s.view(st).studentData.courses
  s.updateStatus(a, 'STU001', 'OnLeave')
  assert.equal(s.view(st).studentData.profile.academicStatus, 'OnLeave')
  assert.deepEqual(s.view(st).studentData.courses, before)
  assert.throws(() => s.updateStatus(a, 'STU001', 'Graduated'))
  assert.equal(s.view(st).studentData.profile.academicStatus, 'OnLeave')
})
test('appointments enforce scope, conflicts and state transitions, and notify the linked student', () => {
  const s = make(),
    a = affairs(s),
    st = login(s)
  s.scheduleAppointment(a, 'STU001', '2026-11-20', '13:00', 'متابعة التسجيل')
  const ap = s.view(a).appointments.at(-1)
  assert.ok(s.view(st).appointments.some((x) => x.id === ap.id))
  assert.throws(() => s.scheduleAppointment(a, 'STU002', '2026-11-20', '13:00', 'متابعة'))
  assert.throws(() => s.scheduleAppointment(a, 'STU016', '2026-11-21', '13:00', 'متابعة'))
  assert.throws(() => s.scheduleAppointment(a, 'STU001', '2026-10-01', '13:00', 'متابعة'))
  assert.throws(() => s.scheduleAppointment(a, 'STU001', '2026-11-21', '29:00', 'متابعة'))
  s.updateAppointment(a, ap.id, 'completed')
  assert.equal(s.view(st).appointments.at(-1).status, 'completed')
  assert.throws(() => s.updateAppointment(a, ap.id, 'cancelled'))
})
test('notifications belong to their recipient and copies cannot mutate internal records', () => {
  const s = make(),
    f = faculty(s),
    st = login(s),
    notification = s.view(st).notifications[0]
  assert.throws(() => s.markNotification(f, notification.id))
  s.markNotification(st, notification.id)
  assert.equal(s.view(st).notifications[0].read, true)
  const v = s.view(st)
  v.studentData.profile.name = 'Tampered'
  v.notifications[0].text = 'Changed'
  assert.equal(s.view(st).studentData.profile.name, studentData.profile.name)
  assert.notEqual(s.view(st).notifications[0].text, 'Changed')
})
test('staff assistants reject out-of-scope identifiers and never receive passwords or hidden assessment data', () => {
  const s = make(),
    f = faculty(s),
    a = affairs(s),
    db = createAcademicSeed(),
    v = s.view(f)
  const outside = db.students.find((st) => !v.students.some((x) => x.id === st.id))
  assert.match(answerStaff(s, f, 'grades ' + outside.profile.studentId), /unavailable/)
  assert.match(answerStaff(s, a, 'student S2600016'), /unavailable/)
  assert.match(answerStaff(s, a, 'grades S2300147'), /restricted/)
  assert.match(answerStaff(s, f, 'grades STAT101 S2300147'), /22\/30/)
  assert.match(answerStaff(s, f, 'grades ENG103 S2300147'), /unavailable/)
  assert.doesNotMatch(answerStaff(s, f, 'grades'), /password|Demo@1234|Faculty@2026/)
  assert.throws(() => answerStaff(s, login(s), 'students'))
  assert.throws(() => s.askStudent(f, 'grades'))
})
test('local persistence survives service recreation and validates saved foreign keys', () => {
  const map = new Map(),
    storage = { getItem: (k) => map.get(k) || null, setItem: (k, v) => map.set(k, v) }
  const first = make({ storage }),
    a = affairs(first)
  first.updateStatus(a, 'STU001', 'OnLeave')
  assert.ok(map.has(STORAGE_KEY))
  const second = make({ storage })
  assert.equal(second.view(login(second)).studentData.profile.academicStatus, 'OnLeave')
  assert.equal(validateAcademicData(JSON.parse(map.get(STORAGE_KEY))), true)
  const invalid = JSON.parse(map.get(STORAGE_KEY))
  invalid.sections[0].facultyId = 'missing'
  map.set(STORAGE_KEY, JSON.stringify(invalid))
  const recovered = make({ storage }),
    session = affairs(recovered)
  assert.ok(recovered.view(session).storageWarning)
  assert.throws(() => recovered.updateStatus(session, 'STU001', 'OnLeave'))
  assert.equal(recovered.view(session).students[0].profile.academicStatus, 'Active')
})
test('storage failures roll back changes and subscriptions fire only after successful commits', () => {
  const s = make({
      storage: {
        getItem: () => null,
        setItem: () => {
          throw new Error('Storage full')
        },
      },
    }),
    a = affairs(s),
    before = s.view(a)
  assert.throws(() => s.updateStatus(a, 'STU001', 'OnLeave'), /Storage full/)
  assert.deepEqual(s.view(a), before)
  let emitted = 0
  const ok = make(),
    session = affairs(ok),
    unsubscribe = ok.subscribe(() => emitted++)
  ok.updateStatus(session, 'STU001', 'OnLeave')
  assert.equal(emitted, 1)
  unsubscribe()
  ok.updateStatus(session, 'STU001', 'Active')
  assert.equal(emitted, 1)
})

test('staff profiles are account-specific and include seeded sidebar information', () => {
  const s = make(),
    db = createAcademicSeed()
  for (const record of [...db.faculty, ...db.employees]) {
    const account = db.users.find((u) => u.id === record.userId)
    const profile = s.view(login(s, account.login, account.password)).profile
    assert.equal(profile.name, record.name)
    assert.equal(profile.facultyId || profile.employeeId, account.login)
    for (const field of ['name', 'avatarInitials', 'department', 'email']) assert.ok(profile[field])
    if (account.role === 'faculty') {
      assert.ok(profile.academicTitle)
      assert.ok(profile.college)
    }
  }
  const dammam = s.view(affairs(s)).profile
  const riyadh = s.view(login(s, 'emp2002', 'Affairs@2026')).profile
  assert.equal(dammam.title, 'أخصائية شؤون الطلاب')
  assert.equal(riyadh.title, 'أخصائي شؤون الطلاب')
  assert.equal(dammam.center, 'Dammam')
  assert.equal(riyadh.center, 'Riyadh')
  assert.notEqual(dammam.email, riyadh.email)
  assert.equal(s.view(faculty(s)).employees, undefined)
})
test('existing v2 saves gain missing staff fields without resetting saved academic or profile changes', () => {
  const saved = createAcademicSeed()
  for (const record of saved.faculty)
    for (const field of ['facultyId', 'academicTitle', 'college', 'avatarInitials'])
      delete record[field]
  for (const record of saved.employees)
    for (const field of ['employeeId', 'department', 'email', 'avatarInitials'])
      delete record[field]
  saved.students[0].profile.academicStatus = 'OnLeave'
  saved.faculty[0].department = 'قسم محفوظ'
  saved.grades.find((g) => g.id === 'GRD001').score = 29
  const storage = { getItem: () => JSON.stringify(saved), setItem: () => {} }
  const s = make({ storage })
  const f = s.view(faculty(s)),
    a = s.view(affairs(s)),
    b = s.view(login(s, 'emp2002', 'Affairs@2026'))
  assert.equal(f.profile.department, 'قسم محفوظ')
  assert.equal(f.profile.facultyId, 'f1001')
  assert.ok(f.profile.academicTitle && f.profile.college)
  assert.equal(a.profile.email, 'emp2001@staff.uniguardian.local')
  assert.equal(b.profile.email, 'emp2002@staff.uniguardian.local')
  assert.equal(a.profile.title, 'أخصائية شؤون الطلاب')
  assert.equal(b.profile.title, 'أخصائي شؤون الطلاب')
  assert.equal(f.storageWarning, '')
  assert.equal(s.view(login(s)).studentData.courses[0].midterm.score, 29)
  assert.equal(s.view(login(s)).studentData.profile.academicStatus, 'OnLeave')
})
