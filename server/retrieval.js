import { answerStudent, riyadhDate } from '../src/studentAssistant.js'
import { messages, PortalError } from './errors.js'
import { courseNamesArabic } from '../src/academic/display.js'
import {
  normalizeQuestion,
  languageOf,
  isAnalysisQuestion,
  isCohortFollowup,
  requestedCourseCodes,
  mentionsStudent,
} from './language.js'
import { analyzeAcademicRisk } from './analysis.js'

const normalize = normalizeQuestion
const pick = (object, keys) =>
  Object.fromEntries(keys.filter((k) => object[k] !== undefined).map((k) => [k, object[k]]))
const limit = (rows) => ({
  total: rows.length,
  records: rows.slice(0, 20),
  truncated: rows.length > 20,
})
const percent = (n, total) => Number(((n / total) * 100).toFixed(1))

export function retrieveContext(view, question, previous = null, today = riyadhDate()) {
  const q = normalize(question)
  const studentRole = view.role === 'student'
  const data = view.studentData
  const students = studentRole ? [{ id: 'self', profile: data.profile }] : view.students
  const courses = studentRole ? data.courses : view.courses || []
  const known = new Set([
    ...students.flatMap((s) => [s.id.toUpperCase(), s.profile.studentId.toUpperCase()]),
    ...courses.map((c) => (c.code || c.id).toUpperCase()),
    ...(view.sections || []).map((s) => s.id),
    ...view.requests.map((r) => r.id),
    ...(view.appointments || []).map((a) => a.id),
    ...(view.grades || []).map((g) => g.id),
    ...(view.attendance || []).map((a) => a.id),
    ...(view.assignments || []).map((a) => a.id),
    ...(view.submissions || []).map((a) => a.id),
  ])
  const identifiers =
    q
      .toUpperCase()
      .match(
        /\b(?:STU\d{3}|S\d{7,9}|SEC\d{3}|REQ\d{3}|APT\d{3}|GRD\d{3}|ATT\d{3}|ASN\d{3}|SUB\d{3}|[A-Z]{2,5}\d{3})\b/g
      ) || []
  if (identifiers.some((id) => !known.has(id))) throw new PortalError(403, messages.permission)
  if (/api.?key|password|كلمه المرور|مفتاح.*(?:واجهه|api)/i.test(q))
    throw new PortalError(403, messages.permission)
  const requestedCodes = requestedCourseCodes(q)
  if (requestedCodes.some((code) => !courses.some((c) => (c.code || c.id) === code)))
    throw new PortalError(403, messages.permission)
  const namedStudents = students.filter((s) => mentionsStudent(q, s))
  const namedCourses = courses.filter(
    (c) =>
      requestedCodes.includes(c.code || c.id) ||
      q.includes(normalize(c.name)) ||
      q.includes(normalize(courseNamesArabic[c.code || c.id] || c.name))
  )
  const hasNewSelector =
    identifiers.length > 0 || namedStudents.length > 0 || namedCourses.length > 0
  const followup =
    !hasNewSelector &&
    !!previous &&
    (/what about|and |that|those|them|it\b|وماذا|ومتى|وموعد|وكم|نفس|هذا|هذه|ذلك|موعده|درجته|تفصيل|المزيد|more|explain/i.test(
      q
    ) ||
      isCohortFollowup(q))
  const selection = {
    studentIds: namedStudents.length
      ? namedStudents.map((s) => s.id)
      : followup
        ? previous.studentIds
        : [],
    codes: namedCourses.length
      ? namedCourses.map((c) => c.code || c.id)
      : followup
        ? previous.codes
        : [],
    sectionIds: identifiers.filter((id) => id.startsWith('SEC')),
  }
  if (followup && !selection.sectionIds.length) selection.sectionIds = previous.sectionIds || []
  const byStudent = (row) =>
    !selection.studentIds.length || selection.studentIds.includes(row.studentId || row.id)
  const intents = {
    assignments: /assignment|submission|grading|deadline|due|واجب|تسليم|مهام/.test(q),
    grades: /grade|score|mark|درج|نتيج|نصفي|كم جبت|جبت كم|كم جايب/.test(q),
    attendance: /attendance|absen|حضور|غياب|غيبات|غايب|حضرت/.test(q),
    requests: /request|excuse|طلب|عذر|اعذار/.test(q),
    appointments:
      /appointment|موعدي|مواعيدي|موعد.*ارشاد|مواعيد.*طلاب|موعد.*طالب|حجز.*موعد|مواعيدي|مواعيد الموظف/.test(
        q
      ),
    notifications: /notification|اشعار/.test(q),
    courses: /course|section|schedule|مقرر|مادة|مواد|شعب|جدول/.test(q),
    profile: /profile|who am i|اسمي|بياناتي|تخصصي|لقبي|بريدي|مسماي|مسمى|وظيفتي|ايميلي|انا مين/.test(
      q
    ),
    students: /student|record|status|طلاب|طالب|سجل|حاله|حالة/.test(q),
    exams: /exam|test|اختبار|امتحان/.test(q),
    planning: /focus|priorit|plan|week|ركز|اسبوع|تنظيم|خطة/.test(q),
  }
  if (/موعد|مواعيد/.test(q) && !intents.appointments) intents.assignments = true
  if (followup && !Object.values(intents).some(Boolean)) Object.assign(intents, previous.intents)
  selection.intents = intents
  selection.language = languageOf(question, previous?.language)
  if (
    view.role === 'affairs' &&
    (intents.grades || intents.attendance || intents.assignments || intents.exams)
  ) {
    throw new PortalError(
      403,
      'تفاصيل التقييم والحضور ضمن صلاحيات عضو هيئة التدريس. يمكنني مساعدتك في السجلات الإدارية والطلبات والمواعيد.'
    )
  }
  if (view.role === 'faculty' && intents.appointments)
    throw new PortalError(403, messages.permission)
  const context = {
    role: view.role,
    dateInRiyadh: today,
    currentUser: {
      name: studentRole ? data.profile.name : view.profile.name,
      ...(!studentRole ? pick(view.profile, ['title', 'academicTitle']) : {}),
    },
    facts: {},
    sourceIds: [],
  }
  if (isAnalysisQuestion(q) || (previous?.cohortIds && isCohortFollowup(q))) {
    const analysis = analyzeAcademicRisk(view, question, previous, today, selection)
    const more = /بقي[ةه]|الباقي|remaining|next|more/.test(q) && analysis.reusedCohort
    const offset = more ? (previous.analysisOffset || 0) + 8 : 0
    const shown = analysis.students.slice(offset, offset + 8)
    const ids = new Set(shown.map((s) => s.studentId))
    context.facts.analysis = {
      policy: analysis.policy,
      total: analysis.students.length,
      students: shown,
      recommendations: analysis.recommendations.filter((r) => ids.has(r.studentId)),
      reusedCohort: analysis.reusedCohort,
      offset,
    }
    context.sourceIds = shown.flatMap((s) => s.evidence.map((e) => e.id))
    Object.assign(selection, {
      cohortIds: analysis.cohortIds,
      analysisSectionIds: analysis.analysisSectionIds,
      analysisOffset: offset,
    })
    return { context, selection }
  }
  const add = (key, rows) => {
    context.facts[key] = limit(rows)
    for (const row of context.facts[key].records) if (row.id) context.sourceIds.push(row.id)
  }
  const describeStudent = (id) => {
    const student = students.find((s) => s.id === id || studentRole)
    return student
      ? { studentName: student.profile.name, universityId: student.profile.studentId }
      : {}
  }
  const selectedRequests = view.requests
    .filter(byStudent)
    .filter(
      (r) =>
        !selection.codes.length ||
        (view.sections || []).some(
          (s) => s.id === r.sectionId && selection.codes.includes(s.courseId)
        ) ||
        studentRole
    )
    .filter((r) => !identifiers.some((id) => id.startsWith('REQ')) || identifiers.includes(r.id))
    .filter((r) => !/pending|معلق|قيد المراجعه|قيد المراجعة/.test(q) || r.status === 'pending')
    .filter((r) => !/excuse|اعذار|عذر/.test(q) || r.kind === 'excuse')
  if (intents.requests) {
    add(
      'requests',
      selectedRequests.map((r) => ({
        ...pick(r, [
          'id',
          'studentId',
          'sectionId',
          'title',
          'description',
          'status',
          'createdAt',
          'decidedAt',
          'decisionNote',
        ]),
        ...describeStudent(r.studentId),
      }))
    )
    const processed = selectedRequests.filter((r) => r.status !== 'pending').length
    Object.assign(context.facts.requests, {
      pendingCount: selectedRequests.length - processed,
      processedCount: processed,
      processedPercentage: selectedRequests.length
        ? percent(processed, selectedRequests.length)
        : null,
    })
  }
  if (intents.appointments)
    add(
      'appointments',
      (view.appointments || [])
        .filter(byStudent)
        .filter(
          (a) => !identifiers.some((id) => id.startsWith('APT')) || identifiers.includes(a.id)
        )
        .map((a) => ({
          ...pick(a, ['id', 'studentId', 'date', 'time', 'subject', 'status']),
          ...describeStudent(a.studentId),
        }))
    )
  if (intents.notifications)
    add(
      'notifications',
      view.notifications.slice(-10).map((n) => pick(n, ['id', 'text', 'createdAt', 'read']))
    )
  if (intents.profile)
    context.facts.profile = studentRole
      ? pick(data.profile, ['name', 'studentId', 'major', 'academicStatus', 'learningCenter'])
      : pick(view.profile, [
          'name',
          'facultyId',
          'employeeId',
          'academicTitle',
          'title',
          'department',
          'college',
          'center',
          'email',
        ])
  if (studentRole) {
    const chosen = data.courses.filter(
      (c) => !selection.codes.length || selection.codes.includes(c.code)
    )
    if (intents.courses)
      add(
        'courses',
        chosen.map((c) => ({ id: c.code, ...pick(c, ['code', 'name', 'credits', 'instructor']) }))
      )
    if (intents.grades || intents.exams) {
      add(
        'grades',
        chosen.map((c) => ({
          id: c.code,
          course: c.code,
          midterm: { ...c.midterm, percentage: percent(c.midterm.score, c.midterm.outOf) },
          gradedAssignments: c.assignments
            .filter((a) => a.score !== undefined)
            .map((a) => pick(a, ['title', 'score', 'outOf'])),
        }))
      )
      context.facts.missing =
        'Final grades, assessment weights and future exam dates are not recorded.'
    }
    if (intents.attendance || intents.planning)
      add(
        'attendance',
        chosen.map((c) => ({
          id: c.code,
          course: c.code,
          ...c.attendance,
          absent: c.attendance.total - c.attendance.attended,
          percentage: percent(c.attendance.attended, c.attendance.total),
        }))
      )
    if (intents.assignments || intents.planning)
      add(
        'assignments',
        chosen
          .flatMap((c) =>
            c.assignments.map((a) => ({
              id: c.code,
              course: c.code,
              ...pick(a, ['title', 'dueDate', 'status', 'score', 'outOf']),
              deadlineState:
                a.status === 'Submitted'
                  ? 'submitted'
                  : a.dueDate < today
                    ? 'pastDue'
                    : a.dueDate === today
                      ? 'today'
                      : 'upcoming',
            }))
          )
          .filter((a) => !/upcoming|قادم/.test(q) || (a.status === 'Pending' && a.dueDate >= today))
      )
  } else if (view.role === 'faculty') {
    const sections = view.sections.filter(
      (s) =>
        (!selection.codes.length || selection.codes.includes(s.courseId)) &&
        (!selection.sectionIds.length || selection.sectionIds.includes(s.id))
    )
    const enrollmentIds = new Set(
      view.enrollments
        .filter((e) => byStudent(e) && sections.some((s) => s.id === e.sectionId))
        .map((e) => e.id)
    )
    const describe = (enrollmentId) => {
      const enr = view.enrollments.find((e) => e.id === enrollmentId)
      const student = students.find((s) => s.id === enr.studentId)
      const section = sections.find((s) => s.id === enr.sectionId)
      return {
        studentId: student.profile.studentId,
        studentName: student.profile.name,
        course: section.courseId,
        sectionId: section.id,
      }
    }
    if (intents.courses)
      add(
        'sections',
        sections.map((s) => ({
          ...pick(s, ['id', 'courseId', 'name', 'day', 'start', 'end', 'room']),
          studentCount: view.enrollments.filter((e) => e.sectionId === s.id).length,
          courseName: view.courses.find((c) => c.id === s.courseId).name,
        }))
      )
    if (intents.grades || intents.exams)
      add(
        'grades',
        view.grades
          .filter((g) => enrollmentIds.has(g.enrollmentId))
          .map((g) => ({
            ...pick(g, ['id', 'kind', 'score', 'outOf']),
            ...describe(g.enrollmentId),
            percentage: percent(g.score, g.outOf),
          }))
      )
    if (intents.attendance)
      add(
        'attendance',
        view.attendance
          .filter((a) => enrollmentIds.has(a.enrollmentId))
          .map((a) => ({
            ...pick(a, ['id', 'attended', 'total']),
            ...describe(a.enrollmentId),
            absent: a.total - a.attended,
            percentage: percent(a.attended, a.total),
          }))
      )
    if (intents.assignments || intents.planning) {
      const awaitingOnly = /await|grading|تقييم|تصحيح/.test(q)
      const unsubmittedOnly = /not submitted|ما سلم|ماسلم|لم يسلم|ما انسل[م]|غير مسلم/.test(q)
      const rows = view.submissions
        .filter((s) => enrollmentIds.has(s.enrollmentId))
        .filter(
          (s) =>
            !awaitingOnly || (s.submittedAt && !view.grades.some((g) => g.submissionId === s.id))
        )
        .filter((s) => !unsubmittedOnly || !s.submittedAt)
        .map((s) => {
          const assignment = view.assignments.find((a) => a.id === s.assignmentId)
          const grade = view.grades.find((g) => g.submissionId === s.id)
          return {
            id: s.id,
            ...describe(s.enrollmentId),
            title: assignment.title,
            dueDate: assignment.dueDate,
            submittedAt: s.submittedAt,
            score: grade?.score ?? null,
            outOf: assignment.outOf,
          }
        })
      add('submissions', rows)
    }
    if (
      intents.students &&
      !intents.grades &&
      !intents.attendance &&
      !intents.assignments &&
      !intents.requests &&
      !intents.notifications
    )
      add(
        'students',
        students
          .filter(byStudent)
          .filter((s) =>
            view.enrollments.some((e) => e.studentId === s.id && enrollmentIds.has(e.id))
          )
          .map((s) => ({ id: s.id, ...s.profile }))
      )
  } else {
    if (
      intents.students &&
      ((!intents.requests && !intents.appointments && !intents.notifications) ||
        /status|حاله|حالة/.test(q))
    )
      add(
        'students',
        students.filter(byStudent).map((s) => ({
          id: s.id,
          ...pick(s.profile, ['name', 'studentId', 'academicStatus', 'major', 'learningCenter']),
          cumulativeGPA: s.academic.cumulativeGPA,
          completedHours: s.academic.completedHours,
          remainingHours: s.academic.remainingHours,
        }))
      )
  }
  if (intents.exams && !studentRole)
    context.facts.missing = 'Future exam dates and final grades are not recorded.'
  if (!Object.keys(context.facts).length)
    context.facts.help =
      'Ask which academic course, assignment, attendance record, request or appointment the user needs. No additional facts were retrieved.'
  context.sourceIds = [...new Set(context.sourceIds)]
  return { context, selection }
}

export function deterministicGpa(view, question) {
  if (
    isAnalysisQuestion(question) &&
    !/calculate.*gpa|احسب.*معدل|what if|لو حصل|اذا حصل/i.test(question)
  )
    return null
  if (!/gpa|معدل|scenario|سيناريو|what if|لو حصل|اذا حصل/i.test(question)) return null
  if (view.role === 'student') return answerStudent(question, view.studentData)
  return /[\u0600-\u06ff]/.test(question)
    ? 'حساب المعدل المتوقع متاح للطالب من حاسبة المعدل، باستخدام درجاته وساعاته المسجلة. لا أستطيع احتساب معدل لطالب من بيانات غير مكتملة.'
    : 'Students can calculate their projected GPA with the GPA calculator using their own credits and grades. I cannot calculate a student GPA from incomplete records.'
}
