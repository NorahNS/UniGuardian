const ensure = (condition, message) => {
  if (!condition) throw new Error('Academic data: ' + message)
}
export function validateAcademicData(db) {
  const tables = [
    'users',
    'students',
    'faculty',
    'employees',
    'courses',
    'sections',
    'enrollments',
    'assignments',
    'submissions',
    'grades',
    'attendance',
    'requests',
    'appointments',
    'notifications',
    'audit',
  ]
  ensure(db.version === 2, 'unsupported version')
  for (const key of tables) {
    ensure(Array.isArray(db[key]), key + ' missing')
    ensure(new Set(db[key].map((x) => x.id)).size === db[key].length, key + ' duplicate IDs')
    ensure(
      db[key].every((x) => typeof x.id === 'string' && x.id),
      key + ' invalid ID'
    )
  }
  const has = (table, id) => db[table].some((x) => x.id === id)
  const get = (table, id) => db[table].find((x) => x.id === id)
  const logins = db.users.flatMap((u) => [u.login, ...u.aliases])
  ensure(new Set(logins).size === logins.length, 'duplicate logins')
  for (const u of db.users) {
    const table = { student: 'students', faculty: 'faculty', affairs: 'employees' }[u.role]
    ensure(table && get(table, u.entityId)?.userId === u.id, 'user role relationship')
    ensure(typeof u.password === 'string' && u.password.length > 0, 'missing password')
    ensure(
      { student: /^s\d{7,9}$/, faculty: /^f\d{4}$/, affairs: /^emp\d{4}$/ }[u.role].test(u.login),
      'login format'
    )
  }
  for (const table of ['students', 'faculty', 'employees'])
    for (const row of db[table])
      ensure(get('users', row.userId)?.entityId === row.id, 'profile user')
  ensure(
    new Set(db.students.map((s) => s.profile.studentId)).size === db.students.length,
    'duplicate university IDs'
  )
  for (const s of db.students) {
    const a = s.academic
    ensure(
      a.gpaScale === 4 &&
        a.completedHours >= 0 &&
        a.completedHours + a.remainingHours === a.totalProgramHours,
      'student credits'
    )
    ensure(
      a.completedQualityPoints >= 0 && a.completedQualityPoints <= a.completedHours * 4,
      'quality points'
    )
    ensure(
      Math.abs(a.cumulativeGPA - a.completedQualityPoints / a.completedHours) < 0.000001 &&
        a.semesterGPA >= 0 &&
        a.semesterGPA <= 4,
      'student GPA'
    )
    ensure(['Active', 'Probation', 'OnLeave'].includes(s.profile.academicStatus), 'academic status')
  }
  for (const c of db.courses)
    ensure(c.id === c.code && Number.isFinite(c.credits) && c.credits > 0, 'course credits')
  for (const s of db.sections)
    ensure(has('courses', s.courseId) && has('faculty', s.facultyId), 'section relationship')
  const enrollmentKeys = db.enrollments.map(
    (e) => e.studentId + ':' + get('sections', e.sectionId)?.courseId
  )
  ensure(new Set(enrollmentKeys).size === enrollmentKeys.length, 'duplicate course enrollment')
  for (const e of db.enrollments)
    ensure(has('students', e.studentId) && has('sections', e.sectionId), 'enrollment relationship')
  for (const a of db.assignments)
    ensure(
      has('sections', a.sectionId) &&
        Number.isFinite(a.outOf) &&
        a.outOf > 0 &&
        /^\d{4}-\d{2}-\d{2}$/.test(a.dueDate),
      'assignment relationship'
    )
  ensure(
    new Set(db.submissions.map((s) => s.enrollmentId + ':' + s.assignmentId)).size ===
      db.submissions.length,
    'duplicate submissions'
  )
  for (const s of db.submissions)
    ensure(
      has('assignments', s.assignmentId) &&
        has('enrollments', s.enrollmentId) &&
        get('assignments', s.assignmentId).sectionId ===
          get('enrollments', s.enrollmentId).sectionId,
      'submission enrollment'
    )
  ensure(
    new Set(db.grades.map((g) => g.enrollmentId + ':' + g.kind + ':' + g.submissionId)).size ===
      db.grades.length,
    'duplicate grades'
  )
  for (const g of db.grades) {
    ensure(
      has('enrollments', g.enrollmentId) &&
        Number.isFinite(g.outOf) &&
        g.outOf > 0 &&
        Number.isFinite(g.score) &&
        g.score >= 0 &&
        g.score <= g.outOf,
      'grade range'
    )
    ensure(g.kind === 'midterm' || g.kind === 'assignment', 'grade kind')
    if (g.kind === 'midterm')
      ensure(g.submissionId === null && g.outOf === 30, 'midterm assessment')
    else {
      const sub = get('submissions', g.submissionId)
      ensure(
        sub &&
          sub.enrollmentId === g.enrollmentId &&
          sub.submittedAt &&
          g.outOf === get('assignments', sub.assignmentId).outOf,
        'assignment grade'
      )
    }
  }
  ensure(
    new Set(db.attendance.map((a) => a.enrollmentId)).size === db.attendance.length,
    'duplicate attendance'
  )
  for (const a of db.attendance)
    ensure(
      has('enrollments', a.enrollmentId) &&
        Number.isInteger(a.total) &&
        Number.isInteger(a.attended) &&
        a.attended >= 0 &&
        a.total > 0 &&
        a.attended <= a.total,
      'attendance range'
    )
  for (const e of db.enrollments) {
    ensure(
      db.grades.filter((g) => g.enrollmentId === e.id && g.kind === 'midterm').length === 1,
      'missing midterm'
    )
    ensure(db.attendance.filter((a) => a.enrollmentId === e.id).length === 1, 'missing attendance')
  }
  for (const r of db.requests) {
    ensure(
      has('students', r.studentId) &&
        ['excuse', 'gradeReview', 'enrollment'].includes(r.kind) &&
        ['pending', 'approved', 'rejected'].includes(r.status),
      'request relationship'
    )
    ensure(r.kind === 'enrollment' || !!r.sectionId, 'course request section')
    ensure(
      !r.sectionId ||
        db.enrollments.some((e) => e.studentId === r.studentId && e.sectionId === r.sectionId),
      'request enrollment'
    )
    ensure(!r.decidedBy || has('users', r.decidedBy), 'request decision actor')
    ensure(
      r.status === 'pending' ? !r.decidedBy && !r.decidedAt : !!r.decidedBy && !!r.decidedAt,
      'request decision state'
    )
  }
  for (const a of db.appointments)
    ensure(
      has('students', a.studentId) &&
        get('employees', a.employeeId)?.center ===
          get('students', a.studentId).profile.learningCenter &&
        ['scheduled', 'completed', 'cancelled'].includes(a.status),
      'appointment relationship'
    )
  for (const n of db.notifications)
    ensure(has('users', n.userId) && typeof n.read === 'boolean', 'notification recipient')
  const targets = {
    request: 'requests',
    grade: 'grades',
    attendance: 'attendance',
    student: 'students',
    appointment: 'appointments',
    notification: 'notifications',
  }
  for (const a of db.audit)
    ensure(
      has('users', a.actorUserId) &&
        (!a.studentId || has('students', a.studentId)) &&
        (!a.sectionId || has('sections', a.sectionId)) &&
        targets[a.targetType] &&
        has(targets[a.targetType], a.targetId),
      'audit relationship'
    )
  return true
}
