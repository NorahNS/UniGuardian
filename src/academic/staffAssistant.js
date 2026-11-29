const normalize = (text) => text.toLowerCase().replace(/[أإآ]/g, 'ا')
export function answerStaff(service, session, question) {
  const v = service.view(session)
  if (!['faculty', 'affairs'].includes(v.role)) throw new Error('غير مصرح.')
  const q = normalize(question),
    arabic = /[\u0600-\u06ff]/.test(question)
  const say = (a, e) => (arabic ? a : e)
  const ids =
    question
      .toUpperCase()
      .match(
        /\b(?:STU\d{3}|S\d{7,9}|REQ\d{3}|SEC\d{3}|APT\d{3}|[A-Z]{2,5}\d{3}|F\d{4}|EMP\d{4})\b/g
      ) || []
  const permitted = new Set([
    ...v.students.flatMap((s) => [s.id, s.profile.studentId]),
    ...v.requests.map((r) => r.id),
    ...(v.sections || []).map((s) => s.id),
    ...(v.courses || []).map((c) => c.code),
    ...(v.appointments || []).map((a) => a.id),
    session.login.toUpperCase(),
  ])
  if (ids.some((id) => !permitted.has(id)))
    return say(
      'لا يمكنني عرض هذا السجل ضمن صلاحيات حسابك.',
      'This record is unavailable within your account permissions.'
    )
  const selected = v.students.filter(
    (s) =>
      q.includes(s.profile.studentId.toLowerCase()) ||
      q.includes(s.id.toLowerCase()) ||
      q.includes(normalize(s.profile.name))
  )
  const studentIds = new Set((selected.length ? selected : v.students).map((s) => s.id))
  const byStudent = (r) => studentIds.has(r.studentId)
  if (/اشعار|notification/.test(q))
    return (
      v.notifications.map((n) => n.text).join('\n') ||
      say('لا توجد إشعارات جديدة.', 'No notifications.')
    )
  if (/سجل العمليات|تاريخ الاجراءات|history|audit/.test(q))
    return (
      v.audit.map((a) => a.createdAt + ' · ' + a.description).join('\n') ||
      say('لا توجد إجراءات مسجلة.', 'No recorded actions.')
    )
  if (/طلب|عذر|اعذار|request|excuse/.test(q)) {
    const rows = v.requests
      .filter(byStudent)
      .filter((r) => !ids.some((id) => id.startsWith('REQ')) || ids.includes(r.id))
    return (
      rows.map((r) => r.id + ' · ' + r.title + ' · ' + r.status).join('\n') ||
      say('لا توجد طلبات مطابقة.', 'No matching requests.')
    )
  }
  if (v.role === 'affairs') {
    if (/موعد|مواعيد|appointment/.test(q))
      return (
        v.appointments
          .filter(byStudent)
          .map((a) => a.id + ' · ' + a.date + ' ' + a.time + ' · ' + a.subject + ' · ' + a.status)
          .join('\n') || say('لا توجد مواعيد مطابقة.', 'No matching appointments.')
      )
    if (/درج|حضور|grade|attendance|assignment/.test(q))
      return say(
        'تفاصيل التقييم والحضور ضمن صلاحيات عضو هيئة التدريس. يمكنني مساعدتك في السجل الإداري والحالة الأكاديمية والطلبات والمواعيد.',
        'Assessment and attendance details are restricted to teaching staff. I can help with administrative records, academic status, requests and appointments.'
      )
    if (/عدد|احصا|kpi|count|summary/.test(q))
      return say(
        `الطلاب: ${v.students.length}، الطلبات المعلقة: ${v.requests.filter((r) => r.status === 'pending').length}، الطلبات المعالجة: ${v.requests.filter((r) => r.status !== 'pending').length}.`,
        `Students: ${v.students.length}; pending requests: ${v.requests.filter((r) => r.status === 'pending').length}; processed requests: ${v.requests.filter((r) => r.status !== 'pending').length}.`
      )
    if (/طالب|طلاب|حاله|حالة|student|status|record/.test(q) || selected.length)
      return (selected.length ? selected : v.students)
        .map(
          (s) =>
            s.profile.studentId +
            ' · ' +
            s.profile.name +
            ' · ' +
            s.profile.academicStatus +
            ' · ' +
            s.academic.cumulativeGPA.toFixed(2) +
            '/4'
        )
        .join('\n')
  } else {
    const sections = v.sections.filter(
      (s) =>
        !ids.some((id) => id.startsWith('SEC') || v.courses.some((c) => c.code === id)) ||
        ids.includes(s.id) ||
        ids.includes(s.courseId)
    )
    const sectionIds = new Set(sections.map((s) => s.id))
    const enrollments = v.enrollments.filter(
      (e) => studentIds.has(e.studentId) && sectionIds.has(e.sectionId)
    )
    const enrollmentIds = new Set(enrollments.map((e) => e.id))
    const name = (enrollmentId) => {
      const e = v.enrollments.find((e) => e.id === enrollmentId)
      const s = v.students.find((s) => s.id === e.studentId)
      return (
        s.profile.studentId +
        ' · ' +
        s.profile.name +
        ' · ' +
        v.sections.find((s) => s.id === e.sectionId).courseId
      )
    }
    if (/حضور|غياب|attendance|absen/.test(q))
      return (
        v.attendance
          .filter((a) => enrollmentIds.has(a.enrollmentId))
          .map((a) => name(a.enrollmentId) + ': ' + a.attended + '/' + a.total)
          .join('\n') || say('لا توجد سجلات مطابقة.', 'No matching records.')
      )
    if (/درج|grade|score/.test(q))
      return (
        v.grades
          .filter((g) => enrollmentIds.has(g.enrollmentId))
          .map((g) => name(g.enrollmentId) + ' · ' + g.kind + ': ' + g.score + '/' + g.outOf)
          .join('\n') || say('لا توجد درجات مطابقة.', 'No matching grades.')
      )
    if (/واجب|تسليم|assignment|grading/.test(q)) {
      const pending = v.submissions.filter(
        (s) =>
          enrollmentIds.has(s.enrollmentId) &&
          s.submittedAt &&
          !v.grades.some((g) => g.submissionId === s.id)
      )
      return (
        pending
          .map(
            (s) =>
              name(s.enrollmentId) +
              ' · ' +
              v.assignments.find((a) => a.id === s.assignmentId).title
          )
          .join('\n') || say('لا توجد تسليمات بانتظار التقييم.', 'No submissions awaiting grading.')
      )
    }
    if (/جدول|schedule|مقرر|شعب|course|section/.test(q))
      return sections
        .map(
          (s) =>
            s.courseId +
            ' · ' +
            s.name +
            ' · ' +
            s.day +
            ' ' +
            s.start +
            '–' +
            s.end +
            ' · ' +
            s.room
        )
        .join('\n')
    if (/طالب|طلاب|student|count|عدد/.test(q) || selected.length)
      return (selected.length ? selected : v.students)
        .map((s) => s.profile.studentId + ' · ' + s.profile.name)
        .join('\n')
  }
  return say(
    'كيف أقدر أساعدك؟ يمكنك السؤال عن الطلاب والطلبات والإشعارات، أو تحديد رقم الطالب. تُنجز الإجراءات من الأقسام المخصصة في البوابة.',
    'How can I help? Ask about students, requests or notifications, or include a student ID. Use the portal sections to carry out changes.'
  )
}
