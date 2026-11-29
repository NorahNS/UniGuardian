import { createAcademicSeed } from './seed.js'
import { validateAcademicData } from './validate.js'
import { answerStudent, riyadhDate } from '../studentAssistant.js'

export const STORAGE_KEY = 'uniguardian.academic.v2'
const clone = (value) => structuredClone(value)
const deny = () => {
  throw new Error('لا تملك صلاحية الوصول إلى هذا السجل.')
}
const requireValue = (condition, message) => {
  if (!condition) throw new Error(message)
}

export function createAcademicService({
  storage = null,
  repository = null,
  now = () => new Date().toISOString(),
} = {}) {
  let db = repository ? repository.load() : createAcademicSeed()
  let storageWarning = ''
  if (storage && !repository) {
    try {
      const raw = storage.getItem(STORAGE_KEY)
      if (raw) {
        const saved = JSON.parse(raw)
        validateAcademicData(saved)
        // Fill newly introduced profile fields in existing v2 saves without
        // replacing stored names, titles, permissions or academic changes.
        for (const table of ['faculty', 'employees']) {
          saved[table] = saved[table].map((profile) => {
            const defaults = db[table].find((record) => record.id === profile.id)
            return defaults ? { ...defaults, ...profile } : profile
          })
        }
        db = saved
      }
    } catch {
      storageWarning =
        'تعذر تحميل التغييرات المحفوظة. تم فتح السجلات الأساسية؛ لن تُحفظ تغييرات جديدة قبل معالجة التخزين.'
    }
  }
  validateAcademicData(db)
  const sessions = new WeakMap()
  const listeners = new Set()
  let revision = 0
  let changing = false
  const refresh = () => {
    if (repository && !changing) db = repository.load()
  }
  const get = (table, id) => db[table].find((row) => row.id === id)
  function user(session) {
    if (!session || !sessions.has(session)) return deny()
    refresh()
    const u = get('users', sessions.get(session))
    if (!u) return deny()
    return u
  }
  function chatUser(session) {
    if (!session || !sessions.has(session)) return deny()
    if (!repository) throw new Error('Chat requires SQLite')
    const u = repository.sessionUser(sessions.get(session))
    if (!u) return deny()
    return u
  }
  function scope(session) {
    const u = user(session)
    if (u.role === 'student')
      return {
        u,
        studentIds: new Set([u.entityId]),
        sectionIds: new Set(
          db.enrollments.filter((e) => e.studentId === u.entityId).map((e) => e.sectionId)
        ),
      }
    if (u.role === 'faculty') {
      const sectionIds = new Set(
        db.sections.filter((s) => s.facultyId === u.entityId).map((s) => s.id)
      )
      return {
        u,
        sectionIds,
        studentIds: new Set(
          db.enrollments.filter((e) => sectionIds.has(e.sectionId)).map((e) => e.studentId)
        ),
      }
    }
    const employee = get('employees', u.entityId)
    return {
      u,
      sectionIds: new Set(),
      studentIds: new Set(
        db.students.filter((s) => s.profile.learningCenter === employee.center).map((s) => s.id)
      ),
    }
  }
  function allowedRequests(s) {
    return db.requests.filter((r) =>
      s.u.role === 'faculty'
        ? s.sectionIds.has(r.sectionId) && ['excuse', 'gradeReview'].includes(r.kind)
        : s.studentIds.has(r.studentId)
    )
  }
  function studentProjection(id) {
    const s = get('students', id)
    return {
      profile: clone(s.profile),
      academic: clone(s.academic),
      semester: db.semester,
      courses: db.enrollments
        .filter((e) => e.studentId === id)
        .map((e) => {
          const section = get('sections', e.sectionId),
            course = get('courses', section.courseId)
          const midterm = db.grades.find((g) => g.enrollmentId === e.id && g.kind === 'midterm')
          const attendance = db.attendance.find((a) => a.enrollmentId === e.id)
          return {
            code: course.code,
            name: course.name,
            credits: course.credits,
            instructor: e.recordedInstructor || get('faculty', section.facultyId).name,
            midterm: { score: midterm.score, outOf: midterm.outOf },
            assignments: db.assignments
              .filter((a) => a.sectionId === section.id)
              .map((a) => {
                const sub = db.submissions.find(
                  (s) => s.assignmentId === a.id && s.enrollmentId === e.id
                )
                const grade = sub && db.grades.find((g) => g.submissionId === sub.id)
                return {
                  title: a.title,
                  dueDate: a.dueDate,
                  status: sub?.submittedAt ? 'Submitted' : 'Pending',
                  ...(grade ? { score: grade.score, outOf: grade.outOf } : {}),
                }
              }),
            attendance: { attended: attendance.attended, total: attendance.total },
          }
        }),
    }
  }
  // Read-only portal data for the student service pages. Comes from the same tables as every
  // other view: every section offered this semester, with the student's own enrollment flagged.
  function studentPortal(id) {
    const own = new Map(
      db.enrollments.filter((e) => e.studentId === id).map((e) => [e.sectionId, e])
    )
    return {
      semester: db.semester,
      sections: db.sections.map((sec) => {
        const course = get('courses', sec.courseId)
        const enrollment = own.get(sec.id)
        return {
          id: sec.id,
          code: course.code,
          name: course.name,
          credits: course.credits,
          section: sec.name,
          semester: sec.semester,
          day: sec.day,
          start: sec.start,
          end: sec.end,
          room: sec.room,
          instructor:
            (enrollment && enrollment.recordedInstructor) || get('faculty', sec.facultyId).name,
          enrolled: !!enrollment,
        }
      }),
    }
  }
  function view(session) {
    const s = scope(session),
      u = s.u
    const requests = allowedRequests(s).map((r) => {
      if (u.role === 'affairs') return clone(r)
      const { adminNote: _internal, ...publicFields } = r
      void _internal
      return publicFields
    })
    const notifications = db.notifications.filter((n) => n.userId === u.id)
    const audit = db.audit.filter((a) =>
      u.role === 'student'
        ? a.studentId === u.entityId && a.targetType !== 'notification'
        : u.role === 'faculty'
          ? a.actorUserId === u.id
          : s.studentIds.has(a.studentId) || a.actorUserId === u.id
    )
    const common = { role: u.role, requests, notifications, audit, storageWarning }
    if (u.role === 'student')
      return clone({
        ...common,
        studentData: studentProjection(u.entityId),
        portal: studentPortal(u.entityId),
        appointments: db.appointments.filter((a) => a.studentId === u.entityId),
      })
    if (u.role === 'affairs')
      return clone({
        ...common,
        profile: get('employees', u.entityId),
        students: db.students
          .filter((st) => s.studentIds.has(st.id))
          .map((st) => ({ id: st.id, profile: st.profile, academic: st.academic })),
        appointments: db.appointments.filter(
          (a) => a.employeeId === u.entityId && s.studentIds.has(a.studentId)
        ),
      })
    const enrollments = db.enrollments.filter((e) => s.sectionIds.has(e.sectionId))
    const enrollmentIds = new Set(enrollments.map((e) => e.id))
    const sections = db.sections.filter((x) => s.sectionIds.has(x.id))
    return clone({
      ...common,
      profile: get('faculty', u.entityId),
      sections,
      courses: db.courses.filter((c) => sections.some((sec) => sec.courseId === c.id)),
      enrollments,
      students: db.students
        .filter((st) => s.studentIds.has(st.id))
        .map((st) => ({
          id: st.id,
          profile: {
            name: st.profile.name,
            studentId: st.profile.studentId,
            academicStatus: st.profile.academicStatus,
          },
        })),
      assignments: db.assignments.filter((a) => s.sectionIds.has(a.sectionId)),
      submissions: db.submissions.filter((sub) => enrollmentIds.has(sub.enrollmentId)),
      grades: db.grades.filter((g) => enrollmentIds.has(g.enrollmentId)),
      attendance: db.attendance.filter((a) => enrollmentIds.has(a.enrollmentId)),
    })
  }
  function readRecord(session, table, id) {
    const v = view(session)
    const row = Array.isArray(v[table]) && v[table].find((r) => r.id === id)
    if (!row) return deny()
    return clone(row)
  }
  const nextId = (table, prefix) =>
    prefix +
    String(
      Math.max(0, ...db[table].map((r) => Number(r.id.slice(prefix.length)) || 0)) + 1
    ).padStart(3, '0')
  function record(
    u,
    { studentId = null, sectionId = null, targetType, targetId, action, description }
  ) {
    db.audit.push({
      id: nextId('audit', 'AUD'),
      actorUserId: u.id,
      studentId,
      sectionId,
      targetType,
      targetId,
      action,
      description,
      createdAt: now(),
    })
  }
  function notify(studentId, text) {
    db.notifications.push({
      id: nextId('notifications', 'NOT'),
      userId: get('students', studentId).userId,
      text,
      createdAt: now(),
      read: false,
    })
  }
  function change(session, callback) {
    if (repository) repository.begin()
    let previous
    try {
      const s = scope(session)
      previous = clone(db)
      changing = true
      callback(s)
      validateAcademicData(db)
      if (storageWarning) throw new Error(storageWarning)
      if (repository) {
        repository.save(previous, db)
        repository.commit()
      } else if (storage) storage.setItem(STORAGE_KEY, JSON.stringify(db))
    } catch (error) {
      if (repository) repository.rollback()
      if (previous) db = previous
      throw error
    } finally {
      changing = false
    }
    revision++
    listeners.forEach((fn) => fn())
  }
  function grade(session, id, score) {
    change(session, (s) => {
      if (s.u.role !== 'faculty') return deny()
      const g = readRecord(session, 'grades', id)
      requireValue(g.kind === 'midterm', 'استخدمي تقييم التسليم للواجبات.')
      requireValue(
        Number.isFinite(score) && score >= 0 && score <= g.outOf,
        'أدخلي درجة ضمن الحد المسموح.'
      )
      const enr = get('enrollments', g.enrollmentId)
      get('grades', id).score = score
      record(s.u, {
        studentId: enr.studentId,
        sectionId: enr.sectionId,
        targetType: 'grade',
        targetId: id,
        action: 'grade.updated',
        description: 'تحديث درجة الاختبار النصفي',
      })
      notify(
        enr.studentId,
        'تم تحديث درجة الاختبار النصفي في ' + get('sections', enr.sectionId).courseId
      )
    })
  }
  function gradeSubmission(session, id, score) {
    change(session, (s) => {
      if (s.u.role !== 'faculty') return deny()
      const sub = readRecord(session, 'submissions', id),
        assignment = get('assignments', sub.assignmentId)
      requireValue(!!sub.submittedAt, 'لم يُسلّم هذا الواجب بعد.')
      requireValue(
        Number.isFinite(score) && score >= 0 && score <= assignment.outOf,
        'أدخلي درجة ضمن الحد المسموح.'
      )
      let g = db.grades.find((g) => g.submissionId === id)
      if (g) g.score = score
      else {
        g = {
          id: nextId('grades', 'GRD'),
          enrollmentId: sub.enrollmentId,
          kind: 'assignment',
          submissionId: id,
          score,
          outOf: assignment.outOf,
        }
        db.grades.push(g)
      }
      const enr = get('enrollments', sub.enrollmentId)
      record(s.u, {
        studentId: enr.studentId,
        sectionId: enr.sectionId,
        targetType: 'grade',
        targetId: g.id,
        action: 'submission.graded',
        description: 'تقييم ' + assignment.title,
      })
      notify(enr.studentId, 'تم تقييم ' + assignment.title)
    })
  }
  function updateAttendance(session, id, attended) {
    change(session, (s) => {
      if (s.u.role !== 'faculty') return deny()
      const a = readRecord(session, 'attendance', id),
        enr = get('enrollments', a.enrollmentId)
      requireValue(
        Number.isInteger(attended) && attended >= 0 && attended <= a.total,
        'عدد الحضور يجب أن يكون عددًا صحيحًا ضمن عدد المحاضرات.'
      )
      get('attendance', id).attended = attended
      record(s.u, {
        studentId: enr.studentId,
        sectionId: enr.sectionId,
        targetType: 'attendance',
        targetId: id,
        action: 'attendance.updated',
        description: 'تحديث الحضور',
      })
      notify(enr.studentId, 'تم تحديث سجل الحضور في ' + get('sections', enr.sectionId).courseId)
    })
  }
  function decideRequest(session, id, status, note = '') {
    change(session, (s) => {
      if (!['faculty', 'affairs'].includes(s.u.role)) return deny()
      const r = readRecord(session, 'requests', id)
      requireValue(r.status === 'pending', 'تمت معالجة الطلب مسبقًا.')
      requireValue(['approved', 'rejected'].includes(status), 'قرار غير صالح.')
      requireValue(
        typeof note === 'string' && note.length <= 1000 && (status !== 'rejected' || note.trim()),
        'أضيفي سبب الرفض (حتى 1000 حرف).'
      )
      Object.assign(get('requests', id), {
        status,
        decisionNote: note.trim(),
        decidedBy: s.u.id,
        decidedAt: now(),
      })
      record(s.u, {
        studentId: r.studentId,
        sectionId: r.sectionId,
        targetType: 'request',
        targetId: id,
        action: 'request.' + status,
        description: r.title,
      })
      notify(r.studentId, 'تم ' + (status === 'approved' ? 'قبول' : 'رفض') + ' طلبك: ' + r.title)
    })
  }
  function updateStatus(session, id, status) {
    change(session, (s) => {
      if (s.u.role !== 'affairs' || !s.studentIds.has(id)) return deny()
      requireValue(['Active', 'Probation', 'OnLeave'].includes(status), 'حالة أكاديمية غير صالحة.')
      get('students', id).profile.academicStatus = status
      record(s.u, {
        studentId: id,
        targetType: 'student',
        targetId: id,
        action: 'status.updated',
        description: 'تحديث الحالة الأكاديمية إلى ' + status,
      })
      notify(id, 'تم تحديث حالتك الأكاديمية.')
    })
  }
  function updateAppointment(session, id, status) {
    change(session, (s) => {
      if (s.u.role !== 'affairs') return deny()
      const a = readRecord(session, 'appointments', id)
      requireValue(
        a.status === 'scheduled' && ['completed', 'cancelled'].includes(status),
        'لا يمكن تغيير هذا الموعد.'
      )
      get('appointments', id).status = status
      record(s.u, {
        studentId: a.studentId,
        targetType: 'appointment',
        targetId: id,
        action: 'appointment.' + status,
        description: a.subject,
      })
      notify(a.studentId, 'تم تحديث حالة موعدك بتاريخ ' + a.date)
    })
  }
  function scheduleAppointment(session, studentId, date, time, subject) {
    change(session, (s) => {
      if (s.u.role !== 'affairs' || !s.studentIds.has(studentId)) return deny()
      requireValue(
        typeof date === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          !Number.isNaN(Date.parse(date)) &&
          new Date(date).toISOString().slice(0, 10) === date &&
          date >= riyadhDate(new Date(now())),
        'اختاري تاريخًا صالحًا من اليوم فصاعدًا.'
      )
      requireValue(
        typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time),
        'اختاري وقتًا صالحًا.'
      )
      requireValue(
        typeof subject === 'string' && subject.trim().length > 0 && subject.length <= 200,
        'أدخلي موضوع الموعد (حتى 200 حرف).'
      )
      requireValue(
        !db.appointments.some(
          (a) =>
            a.status === 'scheduled' &&
            a.date === date &&
            a.time === time &&
            (a.employeeId === s.u.entityId || a.studentId === studentId)
        ),
        'هذا الموعد محجوز بالفعل.'
      )
      const id = nextId('appointments', 'APT')
      db.appointments.push({
        id,
        studentId,
        employeeId: s.u.entityId,
        date,
        time,
        subject: subject.trim(),
        status: 'scheduled',
      })
      record(s.u, {
        studentId,
        targetType: 'appointment',
        targetId: id,
        action: 'appointment.created',
        description: subject.trim(),
      })
      notify(studentId, 'موعد جديد: ' + date + ' ' + time)
    })
  }
  function markNotification(session, id) {
    change(session, (s) => {
      const n = readRecord(session, 'notifications', id)
      get('notifications', n.id).read = true
      record(s.u, {
        targetType: 'notification',
        targetId: id,
        action: 'notification.read',
        description: 'قراءة إشعار',
      })
    })
  }
  return {
    login(login, password) {
      const normalized = String(login).trim().toLowerCase()
      const u = repository
        ? repository.loginAccount(normalized, password)
        : db.users.find(
            (u) =>
              (u.login === normalized || u.aliases.includes(normalized)) && u.password === password
          )
      requireValue(!!u, 'بيانات الدخول غير صحيحة.')
      const session = Object.freeze({ userId: u.id, role: u.role, login: u.login })
      sessions.set(session, u.id)
      return session
    },
    logout(session) {
      user(session)
      sessions.delete(session)
    },
    chatCatalog(session) {
      const u = chatUser(session)
      return repository.chatCatalog(u.id)
    },
    chatRecords(session, plan) {
      const u = chatUser(session)
      return repository.chatRecords(u.id, plan)
    },
    chatGpaData(session) {
      const u = chatUser(session)
      return repository.gpaData(u.id)
    },
    view,
    readRecord,
    grade,
    gradeSubmission,
    updateAttendance,
    decideRequest,
    updateStatus,
    updateAppointment,
    scheduleAppointment,
    markNotification,
    askStudent(session, question) {
      const s = scope(session)
      if (s.u.role !== 'student') return deny()
      const v = view(session)
      const identifiers = question.toUpperCase().match(/\b(?:STU\d{3}|S\d{7,9})\b/g) || []
      if (identifiers.some((id) => id !== s.u.entityId && id !== v.studentData.profile.studentId))
        return 'لا يمكن عرض هذا السجل ضمن صلاحيات حسابك.'
      if (/طلب|request/i.test(question))
        return (
          v.requests
            .map(
              (r) =>
                r.id +
                ' · ' +
                r.title +
                ' · ' +
                r.status +
                (r.decisionNote ? ' · ' + r.decisionNote : '')
            )
            .join('\n') || 'لا توجد طلبات مسجلة.'
        )
      if (/اشعار|إشعار|notification/i.test(question))
        return v.notifications.map((n) => n.text).join('\n') || 'لا توجد إشعارات.'
      if (/موعد إرشاد|موعدي|appointment/i.test(question))
        return (
          v.appointments
            .map((a) => a.date + ' ' + a.time + ' · ' + a.subject + ' · ' + a.status)
            .join('\n') || 'لا توجد مواعيد مسجلة.'
        )
      const result = answerStudent(question, v.studentData)
      if (/grade|درج/i.test(question)) {
        const matches = v.studentData.courses.filter((c) => question.toUpperCase().includes(c.code))
        const graded = (matches.length ? matches : v.studentData.courses).flatMap((c) =>
          c.assignments
            .filter((a) => a.score !== undefined)
            .map((a) => c.code + ' · ' + a.title + ': ' + a.score + '/' + a.outOf)
        )
        return result + (graded.length ? '\n' + graded.join('\n') : '')
      }
      return result
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    getVersion: () => (repository ? repository.getVersion() : revision),
  }
}
