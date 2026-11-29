import { PortalError, messages } from './errors.js'
import { riyadhDate } from '../src/academic/date.js'
import { label } from '../src/academic/labels.js'

export const chatTopics = {
  student: [
    'profile',
    'courses',
    'grades',
    'attendance',
    'assignments',
    'requests',
    'appointments',
    'notifications',
    'risk',
  ],
  faculty: [
    'profile',
    'courses',
    'students',
    'grades',
    'attendance',
    'assignments',
    'requests',
    'notifications',
    'audit',
    'risk',
  ],
  affairs: ['profile', 'students', 'requests', 'appointments', 'notifications', 'audit', 'risk'],
}
const deny = () => {
  throw new PortalError(403, messages.permission)
}
const subject = (id) => 'P' + id.slice(3)

// No role/entity identity in a model plan is accepted. Identity is read from SQL
// using the service's authenticated user ID, never a browser or model role.
function actor(sql, userId) {
  const user = sql
    .prepare('SELECT id,role,studentId,facultyId,employeeId FROM users WHERE id=?')
    .get(userId)
  if (!user || !chatTopics[user.role]) return deny()
  return { ...user, entityId: user.studentId || user.facultyId || user.employeeId }
}
function scope(user, params, assessment = false) {
  if (user.role === 'student') {
    params.push(user.entityId)
    return 'p.id=?'
  }
  if (user.role === 'faculty') {
    params.push(user.entityId)
    return assessment
      ? 's.facultyId=?'
      : 'EXISTS (SELECT 1 FROM enrollments own JOIN sections taught ON taught.id=own.sectionId WHERE own.studentId=p.id AND taught.facultyId=?)'
  }
  params.push(user.entityId)
  return 'p.learningCenter=(SELECT center FROM employees WHERE id=?)'
}

export function readChatCatalog(sql, userId) {
  const user = actor(sql, userId),
    params = []
  const people = sql
    .prepare(
      'SELECT p.id,p.name,p.studentId FROM student_profiles p WHERE ' +
        scope(user, params) +
        ' ORDER BY p.id'
    )
    .all(...params)
  const names = Object.fromEntries(
    people.map((p) => [subject(p.id), { name: p.name, universityId: p.studentId, id: p.id }])
  )
  let courses = []
  if (user.role !== 'affairs') {
    const condition =
      user.role === 'student'
        ? 'EXISTS(SELECT 1 FROM enrollments e WHERE e.sectionId=s.id AND e.studentId=?)'
        : 's.facultyId=?'
    courses = sql
      .prepare(
        'SELECT DISTINCT c.code,c.name FROM courses c JOIN sections s ON s.courseId=c.id WHERE ' +
          condition +
          ' ORDER BY c.code'
      )
      .all(user.entityId)
    const instructors = sql
      .prepare(
        'SELECT DISTINCT f.id,f.name FROM faculty f JOIN sections s ON s.facultyId=f.id WHERE ' +
          condition
      )
      .all(user.entityId)
    for (const f of instructors) names['F' + f.id.slice(3)] = { name: f.name, id: f.id }
  }
  const table = { student: 'student_profiles', faculty: 'faculty', affairs: 'employees' }[user.role]
  const profile = sql.prepare('SELECT * FROM ' + table + ' WHERE id=?').get(user.entityId)
  names.SELF = {
    name: profile.name,
    id: user.entityId,
    universityId: profile.studentId || profile.facultyId || profile.employeeId,
  }
  return {
    userId: user.id,
    role: user.role,
    entityId: user.entityId,
    names,
    capabilities: chatTopics[user.role],
    courses,
    title: profile.title || profile.academicTitle || null,
    campus: user.role === 'affairs' ? profile.center : null,
    tokens: {
      ACCOUNT_SELF: profile.studentId || profile.facultyId || profile.employeeId,
      ...(profile.email ? { EMAIL_SELF: profile.email } : {}),
    },
  }
}

export function readGpaData(sql, userId) {
  const user = actor(sql, userId)
  if (user.role !== 'student') return deny()
  const academic = sql
    .prepare(
      'SELECT completedHours,completedQualityPoints,gpaScale FROM student_academics WHERE id=?'
    )
    .get(user.entityId)
  const courses = sql
    .prepare(
      'SELECT DISTINCT c.code,c.credits FROM enrollments e JOIN sections s ON s.id=e.sectionId JOIN courses c ON c.id=s.courseId WHERE e.studentId=? ORDER BY c.code'
    )
    .all(user.entityId)
  return { academic, courses }
}

// Fixed SELECT fragments. Only bound values and allowlisted topics reach SQL.
export const academicSelects = {
  students: 'SELECT p.id,p.academicStatus,p.major,p.learningCenter FROM student_profiles p',
  courses:
    'SELECT s.id,c.code,c.name,c.credits,s.name AS section,s.day,s.start,s.end,s.room,s.facultyId FROM sections s JOIN courses c ON c.id=s.courseId',
  grades:
    'SELECT g.id,p.id AS subjectId,s.courseId,s.id AS sectionId,g.kind,g.score,g.outOf,ROUND(g.score*100.0/g.outOf,1) AS percentage FROM grades g JOIN enrollments e ON e.id=g.enrollmentId JOIN student_profiles p ON p.id=e.studentId JOIN sections s ON s.id=e.sectionId',
  attendance:
    'SELECT a.id,p.id AS subjectId,s.courseId,s.id AS sectionId,a.attended,a.total,(a.total-a.attended) AS absent,ROUND(a.attended*100.0/a.total,1) AS percentage FROM attendance a JOIN enrollments e ON e.id=a.enrollmentId JOIN student_profiles p ON p.id=e.studentId JOIN sections s ON s.id=e.sectionId',
  assignments:
    'SELECT sub.id,p.id AS subjectId,s.courseId,s.id AS sectionId,a.title,a.dueDate,sub.submittedAt,g.score,a.outOf FROM submissions sub JOIN assignments a ON a.id=sub.assignmentId JOIN enrollments e ON e.id=sub.enrollmentId JOIN student_profiles p ON p.id=e.studentId JOIN sections s ON s.id=e.sectionId LEFT JOIN grades g ON g.submissionId=sub.id',
  requests:
    'SELECT r.id,p.id AS subjectId,r.sectionId,r.kind,r.status,r.title,r.description,r.createdAt,r.decidedAt,r.decisionNote FROM requests r JOIN student_profiles p ON p.id=r.studentId',
  appointments:
    'SELECT a.id,p.id AS subjectId,a.date,a.time,a.subject,a.status FROM appointments a JOIN student_profiles p ON p.id=a.studentId',
  audit:
    'SELECT a.id,p.id AS subjectId,a.action,a.description,a.createdAt FROM audit a LEFT JOIN student_profiles p ON p.id=a.studentId',
}

export function readAcademicContext(sql, userId, plan) {
  const user = actor(sql, userId)
  if (plan.topics.some((t) => !chatTopics[user.role].includes(t))) return deny()
  if (plan.answerIntent === 'cohortAssessment') return readCohortAssessment(sql, user, plan)
  const records = [],
    today = riyadhDate(),
    pageSize = 12
  const add = (topic, rows, total) => {
    for (const row of rows) {
      const { subjectId, facultyId, ...fields } = row
      records.push({
        sourceId: topic + ':' + row.id,
        topic,
        ...fields,
        ...(subjectId ? { person: subject(subjectId) } : {}),
        ...(facultyId ? { instructor: 'F' + facultyId.slice(3) } : {}),
      })
    }
    return { topic, returned: rows.length, total, offset: plan.offset || 0 }
  }
  const pages = []
  for (const topic of plan.topics) {
    if (topic === 'profile') {
      const table = { student: 'student_profiles', faculty: 'faculty', affairs: 'employees' }[
        user.role
      ]
      const fields =
        user.role === 'student'
          ? 'studentId AS account,major,academicStatus,studyType,learningCenter'
          : user.role === 'faculty'
            ? 'facultyId AS account,email,academicTitle,department,college'
            : 'employeeId AS account,email,title,department,center'
      const profile = sql
        .prepare('SELECT id,' + fields + ' FROM ' + table + ' WHERE id=?')
        .get(user.entityId)
      profile.account = 'ACCOUNT_SELF'
      if (profile.email) profile.email = 'EMAIL_SELF'
      const academic =
        user.role === 'student'
          ? sql
              .prepare(
                'SELECT cumulativeGPA,semesterGPA,completedHours,remainingHours,totalProgramHours,completedQualityPoints,gpaScale FROM student_academics WHERE id=?'
              )
              .get(user.entityId)
          : {}
      pages.push(add(topic, [{ ...profile, ...academic, person: 'SELF' }], 1))
      continue
    }
    if (topic === 'notifications') {
      const rows = sql
        .prepare(
          'SELECT id,text,createdAt,read FROM notifications WHERE userId=? ORDER BY createdAt DESC LIMIT 12'
        )
        .all(user.id)
      pages.push(add(topic, rows, rows.length))
      continue
    }
    if (topic === 'risk') {
      // Risk is evidence, not a prerecorded recommendation or official policy.
      const params = [],
        clauses = [scope(user, params)]
      if (plan.people.length) {
        clauses.push('p.id IN (' + plan.people.map(() => '?').join(',') + ')')
        params.push(...plan.people.map((ref) => 'STU' + ref.slice(1)))
      }
      const assessment =
        (user.role === 'faculty' ? ' AND s.facultyId=?' : '') +
        (plan.courses.length
          ? ' AND s.courseId IN (' + plan.courses.map(() => '?').join(',') + ')'
          : '')
      const assessmentArgs = [...(user.role === 'faculty' ? [user.entityId] : []), ...plan.courses]
      if (plan.courses.length) {
        clauses.push(
          'EXISTS(SELECT 1 FROM enrollments scoped_e JOIN sections scoped_s ON scoped_s.id=scoped_e.sectionId WHERE scoped_e.studentId=p.id AND scoped_s.courseId IN (' +
            plan.courses.map(() => '?').join(',') +
            '))'
        )
        params.push(...plan.courses)
      }
      const score =
        user.role === 'affairs'
          ? "CASE WHEN p.academicStatus='Probation' THEN 3 ELSE 0 END + CASE WHEN ac.cumulativeGPA<2 THEN 3 ELSE 0 END + (SELECT COUNT(*) FROM requests r WHERE r.studentId=p.id AND r.status='pending' AND julianday(?) - julianday(substr(r.createdAt,1,10))>=14)"
          : "CASE WHEN p.academicStatus='Probation' THEN 3 ELSE 0 END + COALESCE((SELECT SUM(CASE WHEN a.attended*100.0/a.total<80 THEN 3 ELSE 0 END + CASE WHEN g.score*100.0/g.outOf<60 THEN 3 ELSE 0 END) FROM enrollments e JOIN sections s ON s.id=e.sectionId JOIN attendance a ON a.enrollmentId=e.id JOIN grades g ON g.enrollmentId=e.id AND g.kind='midterm' WHERE e.studentId=p.id" +
            assessment +
            '),0)'
      const prefix = user.role === 'affairs' ? [today] : assessmentArgs
      const metrics =
        user.role === 'affairs'
          ? "(SELECT COUNT(*) FROM requests r WHERE r.studentId=p.id AND r.status='pending') AS pendingRequests,"
          : '(SELECT ROUND(MIN(a.attended*100.0/a.total),1) FROM enrollments e JOIN sections s ON s.id=e.sectionId JOIN attendance a ON a.enrollmentId=e.id WHERE e.studentId=p.id' +
            assessment +
            ') AS lowestAttendancePercentage,' +
            "(SELECT ROUND(MIN(g.score*100.0/g.outOf),1) FROM enrollments e JOIN sections s ON s.id=e.sectionId JOIN grades g ON g.enrollmentId=e.id AND g.kind='midterm' WHERE e.studentId=p.id" +
            assessment +
            ') AS lowestMidtermPercentage,'
      const query =
        'SELECT p.id,p.id AS subjectId,p.academicStatus,' +
        (user.role === 'affairs' ? 'ac.cumulativeGPA,' : '') +
        metrics +
        score +
        ' AS advisoryScore FROM student_profiles p JOIN student_academics ac ON ac.id=p.id WHERE ' +
        clauses.join(' AND ')
      const args = [
          ...(user.role !== 'affairs' ? [...assessmentArgs, ...assessmentArgs] : []),
          ...prefix,
          ...params,
        ],
        count = sql.prepare('SELECT COUNT(*) AS n FROM (' + query + ')').get(...args).n
      const rows = sql
        .prepare(
          'SELECT ranked.*,RANK() OVER (ORDER BY advisoryScore DESC) AS priorityRank,COUNT(*) OVER (PARTITION BY advisoryScore) AS tiedCount,ROW_NUMBER() OVER (ORDER BY advisoryScore DESC,id) AS displayOrder FROM (' +
            query +
            ') ranked ORDER BY advisoryScore DESC,id LIMIT ? OFFSET ?'
        )
        .all(...args, pageSize, plan.offset || 0)
      // Explain the EXISTING score, without changing its formula or thresholds.
      const ids = rows.map((r) => r.id),
        signals = new Map(ids.map((id) => [id, []]))
      for (const row of rows)
        if (row.academicStatus === 'Probation')
          signals.get(row.id).push({ kind: 'recordedProbation', points: 3 })
      if (ids.length && user.role !== 'affairs') {
        const detail = sql
          .prepare(
            "SELECT e.studentId,s.courseId,a.attended,a.total,ROUND(a.attended*100.0/a.total,1) AS attendancePercentage,g.score,g.outOf,ROUND(g.score*100.0/g.outOf,1) AS midtermPercentage FROM enrollments e JOIN sections s ON s.id=e.sectionId JOIN attendance a ON a.enrollmentId=e.id JOIN grades g ON g.enrollmentId=e.id AND g.kind='midterm' WHERE e.studentId IN (" +
              ids.map(() => '?').join(',') +
              ')' +
              assessment
          )
          .all(...ids, ...assessmentArgs)
        for (const d of detail) {
          if ((d.attended * 100) / d.total < 80)
            signals.get(d.studentId).push({
              kind: 'attendance',
              course: d.courseId,
              attended: d.attended,
              total: d.total,
              percentage: d.attendancePercentage,
              points: 3,
            })
          if ((d.score * 100) / d.outOf < 60)
            signals.get(d.studentId).push({
              kind: 'midterm',
              course: d.courseId,
              score: d.score,
              outOf: d.outOf,
              percentage: d.midtermPercentage,
              points: 3,
            })
        }
      } else if (ids.length) {
        for (const row of rows)
          if (row.cumulativeGPA < 2)
            signals.get(row.id).push({ kind: 'recordedGpa', value: row.cumulativeGPA, points: 3 })
        const pending = sql
          .prepare(
            "SELECT id,studentId,createdAt FROM requests WHERE status='pending' AND julianday(?) - julianday(substr(createdAt,1,10))>=14 AND studentId IN (" +
              ids.map(() => '?').join(',') +
              ')'
          )
          .all(today, ...ids)
        for (const r of pending)
          signals
            .get(r.studentId)
            .push({ kind: 'longPendingRequest', request: r.id, createdAt: r.createdAt, points: 1 })
      }
      for (const row of rows) row.indicators = signals.get(row.id)
      pages.push(add(topic, rows, count))
      continue
    }
    const params = [],
      clauses = []
    let select = academicSelects[topic]
    if (topic === 'courses') {
      if (user.role === 'student') {
        clauses.push('EXISTS(SELECT 1 FROM enrollments e WHERE e.sectionId=s.id AND e.studentId=?)')
        params.push(user.entityId)
      } else {
        clauses.push('s.facultyId=?')
        params.push(user.entityId)
      }
    } else if (topic === 'audit') {
      if (user.role === 'faculty') {
        clauses.push('a.actorUserId=?')
        params.push(user.id)
      } else {
        params.push(user.id)
        clauses.push('(a.actorUserId=? OR ' + scope(user, params) + ')')
      }
    } else
      clauses.push(scope(user, params, ['grades', 'attendance', 'assignments'].includes(topic)))
    if (plan.courses.length && ['courses', 'grades', 'attendance', 'assignments'].includes(topic)) {
      clauses.push('s.courseId IN (' + plan.courses.map(() => '?').join(',') + ')')
      params.push(...plan.courses)
    }
    if (plan.people.length && topic !== 'courses') {
      clauses.push('p.id IN (' + plan.people.map(() => '?').join(',') + ')')
      params.push(...plan.people.map((ref) => 'STU' + ref.slice(1)))
    }
    if (topic === 'requests') {
      if (user.role === 'faculty') {
        clauses.push(
          "r.sectionId IN (SELECT id FROM sections WHERE facultyId=?) AND r.kind IN ('excuse','gradeReview')"
        )
        params.push(user.entityId)
      }
      if (plan.courses.length) {
        clauses.push(
          'r.sectionId IN (SELECT id FROM sections WHERE courseId IN (' +
            plan.courses.map(() => '?').join(',') +
            '))'
        )
        params.push(...plan.courses)
      }
      if (plan.status !== 'all') {
        clauses.push('r.status=?')
        params.push(plan.status)
      }
    }
    if (topic === 'appointments' && user.role === 'affairs') {
      clauses.push('a.employeeId=?')
      params.push(user.entityId)
    }
    if (topic === 'students' && user.role === 'affairs')
      select =
        select.replace(
          'p.learningCenter',
          'p.learningCenter,ac.cumulativeGPA,ac.completedHours,ac.remainingHours'
        ) + ' JOIN student_academics ac ON ac.id=p.id'
    const query = select + ' WHERE ' + clauses.join(' AND ')
    const total = sql.prepare('SELECT COUNT(*) AS n FROM (' + query + ')').get(...params).n
    const rows = sql
      .prepare(
        query +
          ' ORDER BY ' +
          (topic === 'courses'
            ? 's.id'
            : topic === 'students'
              ? 'p.id'
              : topic === 'grades'
                ? 'g.id'
                : topic === 'requests'
                  ? 'r.id'
                  : topic === 'assignments'
                    ? 'sub.id'
                    : 'a.id') +
          ' LIMIT ? OFFSET ?'
      )
      .all(...params, pageSize, plan.offset || 0)
    if (topic === 'students') for (const row of rows) row.subjectId = row.id
    pages.push(add(topic, rows, total))
  }
  return {
    role: user.role,
    dateInRiyadh: today,
    records,
    pages,
    missing: [
      'Future exam dates, final grades and assessment weights are not recorded.',
      'Assignment deadlines are date-only; times and extension policies are not recorded.',
    ],
    advisoryPolicy: plan.topics.includes('risk')
      ? {
          sourceId: 'risk:methodology',
          topic: 'methodology',
          official: false,
          scale:
            'Sum of recorded indicator points with no fixed maximum; an advisory follow-up indicator, not an official risk classification.',
          aggregation:
            user.role === 'affairs'
              ? 'Recorded probation once, low recorded GPA once, plus each qualifying pending request.'
              : 'Recorded probation once, plus each qualifying attendance or midterm indicator in each authorized selected section.',
          tieRule:
            'Equal scores share the same priority rank. Identifier order is display order only, not additional risk evidence.',
          ...(user.role === 'affairs'
            ? {
                lowGpaBelow: 2,
                pendingRequestDays: 14,
                weights: { recordedProbation: 3, recordedGpa: 3, longPendingRequest: 1 },
              }
            : {
                attendanceBelow: 80,
                midtermBelow: 60,
                weights: { recordedProbation: 3, attendance: 3, midterm: 3 },
              }),
        }
      : undefined,
  }
}

// Whole-scope aggregates, not aggregates of the twelve-person display page.
// Faculty ownership is applied to sections before every join/aggregation.
function readCohortAssessment(sql, user, plan) {
  if (user.role === 'affairs') return readRequestAssessment(sql, user, plan)
  if (user.role !== 'faculty') return deny()
  const params = [user.entityId],
    sectionWhere = ['facultyId=?'],
    personWhere = []
  if (plan.courses.length) {
    sectionWhere.push('courseId IN (' + plan.courses.map(() => '?').join(',') + ')')
    params.push(...plan.courses)
  }
  if (plan.people.length) {
    personWhere.push('e.studentId IN (' + plan.people.map(() => '?').join(',') + ')')
    params.push(...plan.people.map((p) => 'STU' + p.slice(1)))
  }
  const prefix =
    'WITH selected_sections AS (SELECT id,courseId FROM sections WHERE ' +
    sectionWhere.join(' AND ') +
    '), cohort AS (SELECT e.id,e.studentId,e.sectionId,s.courseId FROM enrollments e JOIN selected_sections s ON s.id=e.sectionId' +
    (personWhere.length ? ' WHERE ' + personWhere.join(' AND ') : '') +
    ') '
  const get = (query, extra = []) => ({ ...sql.prepare(prefix + query).get(...params, ...extra) })
  const scope = get(
    'SELECT COUNT(DISTINCT studentId) AS students,COUNT(*) AS enrollments,COUNT(DISTINCT sectionId) AS sections,COUNT(DISTINCT courseId) AS courses FROM cohort'
  )
  const midterms = get(
    "SELECT COUNT(c.id) AS expected,COUNT(g.id) AS recorded,ROUND(AVG(g.score),1) AS score,30 AS outOf,ROUND(AVG(g.score*100.0/g.outOf),1) AS meanPercentage,ROUND(MIN(g.score*100.0/g.outOf),1) AS minimumPercentage,ROUND(MAX(g.score*100.0/g.outOf),1) AS maximumPercentage,COUNT(CASE WHEN g.score*100.0/g.outOf<60 THEN 1 END) AS belowIndicator,COUNT(CASE WHEN g.score*100.0/g.outOf>=60 THEN 1 END) AS atOrAboveIndicator,COUNT(DISTINCT CASE WHEN g.score*100.0/g.outOf<60 THEN c.studentId END) AS studentsBelowIndicator,60 AS indicatorBelow FROM cohort c LEFT JOIN grades g ON g.enrollmentId=c.id AND g.kind='midterm'"
  )
  const attendance = get(
    'SELECT COUNT(c.id) AS expected,COUNT(a.id) AS recorded,SUM(a.attended) AS attended,SUM(a.total) AS total,SUM(a.total-a.attended) AS absent,ROUND(SUM(a.attended)*100.0/NULLIF(SUM(a.total),0),1) AS percentage,COUNT(CASE WHEN a.attended*100.0/a.total<80 THEN 1 END) AS belowIndicator,COUNT(CASE WHEN a.attended*100.0/a.total>=80 THEN 1 END) AS atOrAboveIndicator,COUNT(DISTINCT CASE WHEN a.attended*100.0/a.total<80 THEN c.studentId END) AS studentsBelowIndicator,80 AS indicatorBelow FROM cohort c LEFT JOIN attendance a ON a.enrollmentId=c.id'
  )
  const assignments = get(
    'SELECT COUNT(a.id) AS expected,COUNT(sub.id) AS recorded,COUNT(sub.submittedAt) AS submitted,COUNT(CASE WHEN sub.id IS NOT NULL AND sub.submittedAt IS NULL THEN 1 END) AS unsubmitted,COUNT(CASE WHEN sub.id IS NOT NULL AND sub.submittedAt IS NULL AND a.dueDate<? THEN 1 END) AS pastDueUnsubmitted,COUNT(CASE WHEN sub.submittedAt IS NOT NULL AND g.id IS NULL THEN 1 END) AS awaitingGrading,COUNT(g.id) AS graded FROM cohort c JOIN assignments a ON a.sectionId=c.sectionId LEFT JOIN submissions sub ON sub.assignmentId=a.id AND sub.enrollmentId=c.id LEFT JOIN grades g ON g.submissionId=sub.id',
    [riyadhDate()]
  )
  const patterns = get(
    "SELECT COUNT(DISTINCT CASE WHEN a.attended*100.0/a.total<80 AND g.score*100.0/g.outOf<60 THEN c.studentId END) AS studentsWithBothIndicators,COUNT(CASE WHEN a.attended*100.0/a.total<80 AND g.score*100.0/g.outOf<60 THEN 1 END) AS enrollmentsWithBothIndicators FROM cohort c LEFT JOIN attendance a ON a.enrollmentId=c.id LEFT JOIN grades g ON g.enrollmentId=c.id AND g.kind='midterm'"
  )
  const courseRows = sql
    .prepare(
      prefix +
        "SELECT c.courseId AS course,COUNT(*) AS enrollments,COUNT(DISTINCT c.studentId) AS students,COUNT(g.id) AS recordedMidterms,ROUND(AVG(g.score*100.0/g.outOf),1) AS meanMidtermPercentage,COUNT(CASE WHEN g.score*100.0/g.outOf<60 THEN 1 END) AS midtermsBelowIndicator,COUNT(a.id) AS recordedAttendance,ROUND(SUM(a.attended)*100.0/NULLIF(SUM(a.total),0),1) AS attendancePercentage,COUNT(CASE WHEN a.attended*100.0/a.total<80 THEN 1 END) AS attendanceBelowIndicator FROM cohort c LEFT JOIN grades g ON g.enrollmentId=c.id AND g.kind='midterm' LEFT JOIN attendance a ON a.enrollmentId=c.id GROUP BY c.courseId ORDER BY c.courseId"
    )
    .all(...params)
    .map((r) => ({ ...r }))
  midterms.missing = midterms.expected - midterms.recorded
  attendance.missing = attendance.expected - attendance.recorded
  assignments.missing = assignments.expected - assignments.recorded
  const records = [
    { sourceId: 'cohort:scope', topic: 'cohort', ...scope },
    {
      sourceId: 'cohort:midterms',
      topic: 'cohort',
      ...midterms,
      unit: 'midterm assessments, not unique students',
    },
    {
      sourceId: 'cohort:attendance',
      topic: 'cohort',
      ...attendance,
      unit: 'student-section attendance records; totals are student-lecture opportunities',
    },
    {
      sourceId: 'cohort:assignments',
      topic: 'cohort',
      ...assignments,
      unit: 'assignment opportunities per enrollment',
    },
    { sourceId: 'cohort:patterns', topic: 'cohort', ...patterns },
    ...courseRows.map((row) => ({
      sourceId: 'cohort:course:' + row.course,
      topic: 'cohort',
      ...row,
    })),
  ]
  return {
    role: user.role,
    dateInRiyadh: riyadhDate(),
    records,
    pages: [],
    cohortScope: plan.cohortScope || 'allAssigned',
    aggregateCoverage: {
      students: scope.students,
      enrollments: scope.enrollments,
      partial: !!(midterms.missing || attendance.missing || assignments.missing),
      missingMidterms: midterms.missing,
      missingAttendance: attendance.missing,
      missingSubmissionStates: assignments.missing,
      paginated: false,
    },
    definitions: {
      attendance:
        'Weighted percentage: SUM(attended)/SUM(total), not an unweighted mean of percentages.',
      thresholds:
        'Below 80% attendance and below 60% midterm are existing advisory follow-up indicators, not official university rules.',
      causation:
        'Co-occurrence does not establish that attendance caused a mark. Counts of assessments/enrollments are not unique student counts.',
    },
    missing: [
      'Final grades, assessment weights, future exam dates and causes of difficulties are not recorded.',
    ],
  }
}

function readRequestAssessment(sql, user, plan) {
  if (plan.topics.some((t) => t !== 'requests') || plan.courses.length) return deny()
  const campus = sql.prepare('SELECT center FROM employees WHERE id=?').get(user.entityId).center
  if (plan.campus && plan.campus !== campus) return deny()
  const params = [],
    conditions = [scope(user, params)]
  if (plan.people.length) {
    conditions.push('p.id IN (' + plan.people.map(() => '?').join(',') + ')')
    params.push(...plan.people.map((p) => 'STU' + p.slice(1)))
  }
  if (plan.status !== 'all') {
    conditions.push('r.status=?')
    params.push(plan.status)
  }
  const base =
    ' FROM requests r JOIN student_profiles p ON p.id=r.studentId WHERE ' + conditions.join(' AND ')
  const summary = {
    ...sql
      .prepare('SELECT COUNT(*) AS requests,COUNT(DISTINCT p.id) AS students' + base)
      .get(...params),
  }
  const groups = (column) =>
    sql
      .prepare(
        'SELECT ' +
          column +
          ' AS category,COUNT(*) AS count' +
          base +
          ' GROUP BY ' +
          column +
          ' ORDER BY count DESC,category'
      )
      .all(...params)
      .map((r) => ({ ...r, label: label(r.category) }))
  const categories = groups('r.kind'),
    statuses = groups('r.status')
  const mostFrequent = categories.filter((r) => r.count === categories[0]?.count)
  return {
    role: user.role,
    dateInRiyadh: riyadhDate(),
    records: [
      {
        sourceId: 'cohort:requests',
        topic: 'cohort',
        campus,
        ...summary,
        categories,
        statuses,
        mostFrequent,
      },
    ],
    pages: [],
    cohortScope: plan.cohortScope || 'allAssigned',
    aggregateCoverage: { ...summary, partial: false, paginated: false },
    definitions: {
      unit: 'Recorded academic requests, not unique students. Categories and statuses are independent distributions; all tied most frequent categories are included.',
    },
    missing: [
      'Only requests recorded for the authenticated campus and selected scope/status are covered. Processing durations, service targets, workload and causes of delay are unavailable; do not infer them from status counts.',
    ],
  }
}
