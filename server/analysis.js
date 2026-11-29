import { normalizeQuestion, languageOf, isCohortFollowup } from './language.js'
import { riyadhDate } from '../src/academic/date.js'

const dayDifference = (a, b) => Math.floor((Date.parse(a) - Date.parse(b)) / 86400000)
const percentage = (a, b) => Number(((a / b) * 100).toFixed(1))
const names = (student) => ({
  studentId: student.id,
  universityId: student.profile.studentId,
  name: student.profile.name,
})
export const advisoryPolicy = {
  attendanceBelowPercent: 80,
  midtermBelowPercent: 60,
  pendingRequestDays: 14,
  descriptionAr: 'مؤشرات متابعة إرشادية وليست سياسة جامعية أو حكمًا رسميًا على التعثر.',
  descriptionEn:
    'Advisory follow-up indicators, not university policy or an official academic-risk determination.',
}

export function analyzeAcademicRisk(
  view,
  question,
  previous = null,
  today = riyadhDate(),
  selection = {}
) {
  const language = languageOf(question, previous?.language),
    q = normalizeQuestion(question)
  const own = view.role === 'student'
  const students = own
    ? [{ id: 'self', profile: view.studentData.profile, academic: view.studentData.academic }]
    : view.students
  const authorizedIds = new Set(students.map((s) => s.id))
  const named = selection.studentIds || []
  const reuse = !named.length && isCohortFollowup(q) && Array.isArray(previous?.cohortIds)
  const cohortIds = reuse ? previous.cohortIds.filter((id) => authorizedIds.has(id)) : named
  const sections = (view.sections || []).filter(
    (s) =>
      (!selection.codes?.length || selection.codes.includes(s.courseId)) &&
      (!selection.sectionIds?.length || selection.sectionIds.includes(s.id)) &&
      (!reuse || !previous.analysisSectionIds?.length || previous.analysisSectionIds.includes(s.id))
  )
  const sectionIds = new Set(sections.map((s) => s.id))
  const candidates = students.filter((s) => !cohortIds.length || cohortIds.includes(s.id))
  // An empty previously identified group must remain empty, not expand to every student.
  if (reuse && !cohortIds.length)
    return {
      language,
      students: [],
      cohortIds: [],
      analysisSectionIds: [],
      reusedCohort: true,
      policy: advisoryPolicy,
      recommendations: [],
    }
  const rows = candidates
    .map((student) => {
      const evidence = []
      const add = (id, kind, weight, ar, en, extra = {}) =>
        evidence.push({ id, kind, weight, ar, en, ...extra })
      if (student.profile.academicStatus === 'Probation')
        add(
          'status:' + student.id,
          'status',
          3,
          'الحالة الأكاديمية المسجلة: إنذار أكاديمي.',
          'Recorded academic status: probation.'
        )
      if ((own || view.role === 'affairs') && student.academic?.cumulativeGPA < 2)
        add(
          'gpa:' + student.id,
          'gpa',
          3,
          'المعدل التراكمي المسجل ' + student.academic.cumulativeGPA.toFixed(2) + '/4.',
          'Recorded cumulative GPA ' + student.academic.cumulativeGPA.toFixed(2) + '/4.'
        )
      const enrollments = own
        ? view.studentData.courses
            .filter((c) => !selection.codes?.length || selection.codes.includes(c.code))
            .map((c) => ({
              id: c.code,
              course: c.code,
              attendance: c.attendance,
              midterm: c.midterm,
              assignments: c.assignments,
            }))
        : view.role === 'faculty'
          ? view.enrollments
              .filter((e) => e.studentId === student.id && sectionIds.has(e.sectionId))
              .map((e) => {
                const section = sections.find((s) => s.id === e.sectionId),
                  a = view.attendance.find((a) => a.enrollmentId === e.id),
                  g = view.grades.find((g) => g.enrollmentId === e.id && g.kind === 'midterm')
                return {
                  id: e.id,
                  course: section.courseId,
                  attendance: a,
                  midterm: g,
                  assignments: view.assignments
                    .filter((a) => a.sectionId === e.sectionId)
                    .map((a) => {
                      const sub = view.submissions.find(
                        (s) => s.assignmentId === a.id && s.enrollmentId === e.id
                      )
                      return { ...a, status: sub?.submittedAt ? 'Submitted' : 'Pending' }
                    }),
                }
              })
          : []
      for (const enrollment of enrollments) {
        const a = enrollment.attendance,
          g = enrollment.midterm
        if (a && percentage(a.attended, a.total) < advisoryPolicy.attendanceBelowPercent) {
          const value = percentage(a.attended, a.total)
          add(
            'attendance:' + enrollment.id,
            'attendance',
            3,
            enrollment.course +
              ': الحضور ' +
              a.attended +
              '/' +
              a.total +
              ' (' +
              value +
              '٪)، أقل من مؤشر المتابعة ' +
              advisoryPolicy.attendanceBelowPercent +
              '٪.',
            enrollment.course +
              ': attendance ' +
              a.attended +
              '/' +
              a.total +
              ' (' +
              value +
              '%), below the advisory ' +
              advisoryPolicy.attendanceBelowPercent +
              '% indicator.',
            { course: enrollment.course }
          )
        }
        if (g && percentage(g.score, g.outOf) < advisoryPolicy.midtermBelowPercent)
          add(
            'midterm:' + enrollment.id,
            'midterm',
            3,
            enrollment.course +
              ': درجة النصفي ' +
              g.score +
              '/' +
              g.outOf +
              ' (' +
              percentage(g.score, g.outOf) +
              '٪).',
            enrollment.course +
              ': midterm ' +
              g.score +
              '/' +
              g.outOf +
              ' (' +
              percentage(g.score, g.outOf) +
              '%).',
            { course: enrollment.course }
          )
        for (const a of enrollment.assignments)
          if (a.status === 'Pending' && a.dueDate < today)
            add(
              'overdue:' + enrollment.id + ':' + a.title,
              'overdue',
              2,
              enrollment.course +
                ': ' +
                a.title +
                '، موعد التسليم المسجل ' +
                a.dueDate +
                '، والحالة لا تزال معلقة.',
              enrollment.course +
                ': ' +
                a.title +
                ', recorded deadline ' +
                a.dueDate +
                ', still pending.',
              { course: enrollment.course }
            )
      }
      // Administrative analysis intentionally has no section assessments or attendance.
      if (own || view.role === 'affairs') {
        for (const r of view.requests.filter((r) => own || r.studentId === student.id)) {
          const days = dayDifference(today, r.createdAt.slice(0, 10))
          if (r.status === 'pending' && days >= advisoryPolicy.pendingRequestDays)
            add(
              'request:' + r.id,
              'request',
              1,
              'الطلب ' +
                r.id +
                ' قيد المراجعة منذ ' +
                days +
                ' يومًا (من ' +
                r.createdAt.slice(0, 10) +
                ').',
              'Request ' +
                r.id +
                ' has been pending for ' +
                days +
                ' days (since ' +
                r.createdAt.slice(0, 10) +
                ').'
            )
        }
        for (const a of (view.appointments || []).filter((a) => own || a.studentId === student.id))
          if (a.status === 'scheduled' && a.date < today)
            add(
              'appointment:' + a.id,
              'appointment',
              1,
              'الموعد ' +
                a.id +
                ' بتاريخ ' +
                a.date +
                ' لا يزال مجدولًا؛ لا يوجد سجل يثبت الحضور أو عدمه.',
              'Appointment ' +
                a.id +
                ' dated ' +
                a.date +
                ' remains scheduled; attendance or absence is not confirmed.'
            )
      }
      return {
        ...names(student),
        priorityScore: evidence.reduce((sum, e) => sum + e.weight, 0),
        evidence,
      }
    })
    .filter((s) => reuse || named.length || s.evidence.length)
    .sort(
      (a, b) => b.priorityScore - a.priorityScore || a.universityId.localeCompare(b.universityId)
    )
  rows.forEach((s, index) => {
    s.rank = index + 1
  })
  const recommendations = []
  const actions = {
    attendance: [
      'التواصل لتحديد سبب انخفاض الحضور ومراجعة سجل المحاضرات، ثم اقتراح متابعة مناسبة.',
      'Discuss attendance barriers, verify the lecture register and propose appropriate follow-up.',
    ],
    midterm: [
      'مراجعة إجابات النصفي وتحديد محاور المراجعة من ورقة الاختبار قبل اقتراح خطة تعلم موجهة.',
      'Review the actual midterm answers and identify revision topics before proposing a targeted learning plan.',
    ],
    overdue: [
      'التحقق من حالة تسليم المهمة، ثم الاتفاق على خطوات إنجاز وفق سياسة المقرر المتاحة؛ لا يُفترض تمديد الموعد.',
      'Verify submission status and agree on completion steps under the available course policy; do not assume a deadline extension.',
    ],
    status: [
      'اقتراح مراجعة الخطة الدراسية مع الإرشاد الأكاديمي قبل أي تعديل للتسجيل.',
      'Propose reviewing the study plan with academic advising before any enrollment change.',
    ],
    gpa: [
      'اقتراح جلسة إرشاد لمراجعة الساعات والخطة الدراسية، مع استخدام حاسبة المعدل لأي تقدير مستقبلي.',
      'Propose an advising session to review credits and the study plan; use the GPA calculator for projections.',
    ],
    request: [
      'متابعة الطلب والتحقق من متطلبات معالجته دون افتراض وجود مستندات ناقصة.',
      'Follow up the request and verify its processing requirements without assuming documents are missing.',
    ],
    appointment: [
      'التحقق من نتيجة الموعد أولًا، ثم اقتراح إعادة الجدولة عند الحاجة.',
      'Verify the appointment outcome first, then propose rescheduling if needed.',
    ],
  }
  for (const student of rows)
    for (const kind of [...new Set(student.evidence.map((e) => e.kind))]) {
      const evidenceIds = student.evidence.filter((e) => e.kind === kind).map((e) => e.id)
      recommendations.push({
        id: 'rec:' + student.studentId + ':' + kind,
        studentId: student.studentId,
        name: student.name,
        kind,
        evidenceIds,
        ar: actions[kind][0],
        en: actions[kind][1],
      })
    }
  return {
    language,
    students: rows,
    cohortIds: rows.map((s) => s.studentId),
    analysisSectionIds: [...sectionIds],
    reusedCohort: reuse,
    policy: advisoryPolicy,
    recommendations,
  }
}
