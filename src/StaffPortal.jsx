import { useRef, useState } from 'react'
import PortalInfo from './PortalInfo.jsx'
import StaffChat from './StaffChat.jsx'
import StaffProfileCard from './StaffProfileCard.jsx'
import { label } from './academic/labels.js'
import { riyadhDate } from './academic/date.js'
import './StudentDashboard.css'
import './StaffPortal.css'

function Empty({ children = 'لا توجد سجلات لعرضها حاليًا.' }) {
  return <p className="portal-empty">{children}</p>
}
function Badge({ value }) {
  return <span className={'portal-badge ' + value}>{label(value)}</span>
}
function Table({ headings, children }) {
  return (
    <div className="portal-table-scroll">
      <table>
        <thead>
          <tr>
            {headings.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export default function StaffPortal({ role, session, view, service, onLogout, revision }) {
  const faculty = role === 'faculty'
  const [tab, setTab] = useState('overview'),
    [search, setSearch] = useState(''),
    [sectionId, setSectionId] = useState(view.sections?.[0]?.id || '')
  const [requestFilter, setRequestFilter] = useState('all'),
    [notice, setNotice] = useState(null),
    [chatOpen, setChatOpen] = useState(false)
  const launcher = useRef(null)
  const title = faculty ? 'بوابة عضو هيئة التدريس' : 'بوابة شؤون الطلاب'
  const navigation = faculty
    ? [
        ['overview', 'نظرة عامة'],
        ['courses', 'المقررات والجدول'],
        ['gradebook', 'الدرجات والحضور'],
        ['assignments', 'تقييم الواجبات'],
        ['requests', 'الطلبات الأكاديمية'],
        ['notifications', 'الإشعارات'],
        ['history', 'سجل الإجراءات'],
      ]
    : [
        ['overview', 'نظرة عامة'],
        ['students', 'سجلات الطلاب'],
        ['requests', 'الطلبات والأعذار'],
        ['appointments', 'مواعيد الطلاب'],
        ['notifications', 'الإشعارات'],
        ['history', 'سجل الإجراءات'],
      ]
  const student = (id) => view.students.find((s) => s.id === id)
  const studentName = (id) => student(id)?.profile.name || 'سجل غير متاح'
  const pending = view.requests.filter((r) => r.status === 'pending')
  const waiting = faculty
    ? view.submissions.filter(
        (s) => s.submittedAt && !view.grades.some((g) => g.submissionId === s.id)
      )
    : []
  const unread = view.notifications.filter((n) => !n.read)
  const processed = view.requests.length - pending.length
  const requests = view.requests.filter(
    (r) =>
      (requestFilter === 'all' || r.status === requestFilter || r.kind === requestFilter) &&
      (!search ||
        (studentName(r.studentId) + ' ' + student(r.studentId)?.profile.studentId + ' ' + r.id)
          .toLowerCase()
          .includes(search.toLowerCase()))
  )
  async function run(action, message = 'تم حفظ التغييرات بنجاح.') {
    try {
      await action()
      setNotice({ text: message, error: false })
    } catch (error) {
      setNotice({ text: error.message, error: true })
    }
  }
  function navigate(id) {
    setTab(id)
    setSearch('')
    setNotice(null)
  }
  const matchingStudents = view.students.filter((s) =>
    (s.profile.name + ' ' + s.profile.studentId).toLowerCase().includes(search.toLowerCase())
  )
  const sectionEnrollments = faculty
    ? view.enrollments.filter((e) => e.sectionId === sectionId)
    : []
  const cards = faculty
    ? [
        ['الشعب الدراسية', view.sections.length],
        ['الطلاب المسجلون', view.students.length],
        ['تسليمات تنتظر التقييم', waiting.length],
        ['طلبات قيد المراجعة', pending.length],
      ]
    : [
        ['الطلاب في المركز', view.students.length],
        ['طلبات قيد المراجعة', pending.length],
        ['الطلبات المعالجة', processed],
        [
          'نسبة إنجاز الطلبات',
          view.requests.length ? Math.round((processed / view.requests.length) * 100) + '٪' : '—',
        ],
      ]
  return (
    <div className="student-dashboard staff-portal" dir="rtl">
      <div inert={chatOpen}>
        <header className="student-topbar">
          <span className="project-wordmark" lang="en" dir="ltr">UniGuardian AI</span>
          <span className="portal-brand">{title}</span>
          <div className="student-user">
            <span className="mini-avatar">{faculty ? 'F' : 'A'}</span>
            <span>
              <b dir="auto">{view.profile.name}</b>
              <small dir="ltr">{session.login}</small>
            </span>
          </div>
          <button type="button" className="logout-button" onClick={onLogout}>
            تسجيل الخروج ↪
          </button>
        </header>
        <div className="portal-layout">
          <aside className="portal-sidebar">
            <StaffProfileCard profile={view.profile} role={role} />
            <nav aria-label="أقسام البوابة">
              {navigation.map(([id, text]) => (
                <button
                  type="button"
                  key={id}
                  aria-current={tab === id ? 'page' : undefined}
                  onClick={() => navigate(id)}
                >
                  {text}
                  {id === 'notifications' && unread.length > 0 && <span>{unread.length}</span>}
                </button>
              ))}
            </nav>
            <div className="sidebar-footer">
              الفصل الدراسي
              <br />
              <b dir="ltr">Fall 2026</b>
            </div>
          </aside>
          <main className="portal-main">
            <div className="portal-heading">
              <div>
                <p>{title}</p>
                <h1>{navigation.find(([id]) => id === tab)?.[1]}</h1>
              </div>
              <span className="portal-date">{riyadhDate()} · الرياض</span>
            </div>
            {view.storageWarning && (
              <div role="alert" className="portal-notice error">
                {view.storageWarning}
              </div>
            )}
            {notice && (
              <div
                role={notice.error ? 'alert' : 'status'}
                className={'portal-notice ' + (notice.error ? 'error' : 'success')}
              >
                <span>{notice.text}</span>
                <button type="button" onClick={() => setNotice(null)} aria-label="إغلاق التنبيه">
                  ×
                </button>
              </div>
            )}
            {tab === 'overview' && (
              <>
                <section className="portal-welcome">
                  <div>
                    <span>أهلًا بك</span>
                    <h2 dir="auto">{view.profile.name}</h2>
                    <p>
                      {faculty
                        ? view.profile.department
                        : label(view.profile.center) + ' · ' + view.profile.title}
                    </p>
                  </div>
                  <span className="welcome-emblem" aria-hidden="true">
                    ✦
                  </span>
                </section>
                <div className="portal-kpis">
                  {cards.map(([text, value]) => (
                    <section className="portal-card kpi" key={text}>
                      <span>{text}</span>
                      <strong>{value}</strong>
                    </section>
                  ))}
                </div>
                <div className="portal-columns">
                  <section className="portal-card">
                    <div className="card-heading">
                      <h2>{faculty ? 'الشعب المسندة إليك' : 'أحدث الطلبات'}</h2>
                      <button
                        type="button"
                        onClick={() => navigate(faculty ? 'courses' : 'requests')}
                      >
                        عرض الكل ←
                      </button>
                    </div>
                    {faculty
                      ? view.sections.map((s) => (
                          <div className="portal-list-row" key={s.id}>
                            <div>
                              <b dir="ltr">
                                {s.courseId} · {s.name}
                              </b>
                              <small>{view.courses.find((c) => c.id === s.courseId)?.name}</small>
                            </div>
                            <span>
                              {view.enrollments.filter((e) => e.sectionId === s.id).length} طالب
                            </span>
                          </div>
                        ))
                      : pending.slice(0, 4).map((r) => (
                          <div className="portal-list-row" key={r.id}>
                            <div>
                              <b>{r.title}</b>
                              <small>{studentName(r.studentId)}</small>
                            </div>
                            <Badge value={r.status} />
                          </div>
                        ))}
                    {!faculty && !pending.length && <Empty>جميع الطلبات تمت مراجعتها.</Empty>}
                  </section>
                  <section className="portal-card">
                    <div className="card-heading">
                      <h2>الإشعارات</h2>
                      <button type="button" onClick={() => navigate('notifications')}>
                        عرض الكل ←
                      </button>
                    </div>
                    {view.notifications
                      .slice(-4)
                      .reverse()
                      .map((n) => (
                        <p className="portal-list-row" key={n.id}>
                          {n.text}
                        </p>
                      ))}
                    {!view.notifications.length && <Empty />}
                  </section>
                </div>
              </>
            )}
            {tab === 'courses' && faculty && (
              <>
                <div className="portal-course-grid">
                  {view.sections.map((s) => (
                    <section className="portal-card" key={s.id}>
                      <span className="course-code" dir="ltr">
                        {s.courseId} · {s.name}
                      </span>
                      <h2>{view.courses.find((c) => c.id === s.courseId)?.name}</h2>
                      <p>
                        {view.enrollments.filter((e) => e.sectionId === s.id).length} طالب ·{' '}
                        {view.courses.find((c) => c.id === s.courseId)?.credits} ساعات
                      </p>
                      <button
                        className="portal-primary"
                        type="button"
                        onClick={() => {
                          setSectionId(s.id)
                          navigate('gradebook')
                        }}
                      >
                        فتح سجل الشعبة
                      </button>
                    </section>
                  ))}
                </div>
                <section className="portal-card">
                  <h2>الجدول التدريسي</h2>
                  <Table headings={['المقرر', 'الشعبة', 'اليوم', 'الوقت', 'القاعة']}>
                    {view.sections.map((s) => (
                      <tr key={s.id}>
                        <td dir="ltr">{s.courseId}</td>
                        <td>{s.name}</td>
                        <td>{s.day}</td>
                        <td dir="ltr">
                          {s.start}–{s.end}
                        </td>
                        <td>{s.room}</td>
                      </tr>
                    ))}
                  </Table>
                </section>
              </>
            )}
            {tab === 'gradebook' && faculty && (
              <section className="portal-card">
                <div className="card-heading">
                  <h2>سجل الدرجات والحضور</h2>
                  <label>
                    الشعبة{' '}
                    <select value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                      {view.sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.courseId} · {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="portal-muted">
                  الدرجات المعروضة للاختبار النصفي من 30. يعرض الحضور عدد المحاضرات المسجلة.
                </p>
                <Table headings={['الطالب', 'الرقم الجامعي', 'درجة الاختبار النصفي', 'الحضور']}>
                  {sectionEnrollments.map((enr) => {
                    const g = view.grades.find(
                        (g) => g.enrollmentId === enr.id && g.kind === 'midterm'
                      ),
                      a = view.attendance.find((a) => a.enrollmentId === enr.id)
                    return (
                      <tr key={enr.id}>
                        <td>{studentName(enr.studentId)}</td>
                        <td dir="ltr">{student(enr.studentId)?.profile.studentId}</td>
                        <td>
                          <form
                            className="inline-edit"
                            key={'grade' + revision + enr.id}
                            onSubmit={(e) => {
                              e.preventDefault()
                              const score = Number(new FormData(e.currentTarget).get('score'))
                              run(() => service.grade(session, g.id, score))
                            }}
                          >
                            <input
                              aria-label={'درجة ' + studentName(enr.studentId)}
                              name="score"
                              type="number"
                              step=".5"
                              min="0"
                              max={g.outOf}
                              defaultValue={g.score}
                              required
                            />
                            <span> / {g.outOf}</span>
                            <button type="submit">حفظ</button>
                          </form>
                        </td>
                        <td>
                          <form
                            className="inline-edit"
                            key={'attendance' + revision + enr.id}
                            onSubmit={(e) => {
                              e.preventDefault()
                              const count = Number(new FormData(e.currentTarget).get('attended'))
                              run(() => service.updateAttendance(session, a.id, count))
                            }}
                          >
                            <input
                              aria-label={'حضور ' + studentName(enr.studentId)}
                              name="attended"
                              type="number"
                              min="0"
                              max={a.total}
                              defaultValue={a.attended}
                              required
                            />
                            <span> / {a.total}</span>
                            <button type="submit">حفظ</button>
                          </form>
                        </td>
                      </tr>
                    )
                  })}
                </Table>
                {!sectionEnrollments.length && <Empty>لا يوجد طلاب مسجلون في هذه الشعبة.</Empty>}
              </section>
            )}
            {tab === 'assignments' && faculty && (
              <section className="portal-card">
                <h2>التسليمات التي تنتظر التقييم</h2>
                <p className="portal-muted">
                  تظهر هنا الواجبات المسلّمة التي لم تُرصد درجاتها بعد.
                </p>
                <Table headings={['الطالب', 'المقرر', 'الواجب', 'تاريخ التسليم', 'التقييم']}>
                  {waiting.map((sub) => {
                    const enr = view.enrollments.find((e) => e.id === sub.enrollmentId),
                      assignment = view.assignments.find((a) => a.id === sub.assignmentId)
                    return (
                      <tr key={sub.id}>
                        <td>{studentName(enr.studentId)}</td>
                        <td dir="ltr">
                          {view.sections.find((s) => s.id === enr.sectionId)?.courseId}
                        </td>
                        <td>{assignment.title}</td>
                        <td dir="ltr">{sub.submittedAt.slice(0, 10)}</td>
                        <td>
                          <form
                            className="inline-edit"
                            onSubmit={(e) => {
                              e.preventDefault()
                              const score = Number(new FormData(e.currentTarget).get('score'))
                              run(() => service.gradeSubmission(session, sub.id, score))
                            }}
                          >
                            <input
                              aria-label={
                                'تقييم ' + assignment.title + ' ' + studentName(enr.studentId)
                              }
                              name="score"
                              type="number"
                              step=".5"
                              min="0"
                              max={assignment.outOf}
                              required
                            />
                            <span> / {assignment.outOf}</span>
                            <button type="submit">رصد الدرجة</button>
                          </form>
                        </td>
                      </tr>
                    )
                  })}
                </Table>
                {!waiting.length && (
                  <Empty>لا توجد تسليمات تنتظر التقييم. جميع التسليمات الحالية مُقيّمة.</Empty>
                )}
              </section>
            )}
            {tab === 'students' && !faculty && (
              <section className="portal-card">
                <div className="card-heading">
                  <h2>سجلات الطلاب · {label(view.profile.center)}</h2>
                  <label>
                    بحث{' '}
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="اسم الطالب أو رقمه الجامعي"
                    />
                  </label>
                </div>
                <Table
                  headings={[
                    'الطالب',
                    'الرقم الجامعي',
                    'المعدل التراكمي',
                    'الساعات المجتازة',
                    'الحالة الأكاديمية',
                  ]}
                >
                  {matchingStudents.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <details>
                          <summary>{s.profile.name}</summary>
                          <p className="portal-muted">
                            {s.profile.major} · {s.profile.entryYear}
                            <br />
                            الساعات المتبقية: {s.academic.remainingHours} /{' '}
                            {s.academic.totalProgramHours}
                          </p>
                        </details>
                      </td>
                      <td dir="ltr">{s.profile.studentId}</td>
                      <td>{s.academic.cumulativeGPA.toFixed(2)} / 4</td>
                      <td>{s.academic.completedHours}</td>
                      <td>
                        <form
                          className="inline-edit"
                          key={s.id + revision}
                          onSubmit={(e) => {
                            e.preventDefault()
                            const status = new FormData(e.currentTarget).get('status')
                            run(() => service.updateStatus(session, s.id, status))
                          }}
                        >
                          <select
                            aria-label={'حالة ' + s.profile.name}
                            name="status"
                            defaultValue={s.profile.academicStatus}
                          >
                            {['Active', 'Probation', 'OnLeave'].map((value) => (
                              <option key={value} value={value}>
                                {label(value)}
                              </option>
                            ))}
                          </select>
                          <button type="submit">تحديث</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </Table>
                {!matchingStudents.length && <Empty>لا يوجد طالب يطابق البحث.</Empty>}
              </section>
            )}
            {tab === 'requests' && (
              <section className="portal-card">
                <div className="card-heading">
                  <h2>{faculty ? 'طلبات طلاب الشعب' : 'الطلبات الأكاديمية والأعذار'}</h2>
                  <label>
                    عرض{' '}
                    <select
                      value={requestFilter}
                      onChange={(e) => setRequestFilter(e.target.value)}
                    >
                      <option value="all">جميع الطلبات</option>
                      {['pending', 'approved', 'rejected', 'excuse'].map((v) => (
                        <option key={v} value={v}>
                          {label(v)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="portal-search">
                  بحث بالاسم أو الرقم{' '}
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="اسم الطالب، رقمه أو رقم الطلب"
                  />
                </label>
                <div className="request-list">
                  {requests.map((r) => (
                    <article className="request-item" key={r.id}>
                      <div className="card-heading">
                        <div>
                          <small dir="ltr">
                            {r.id} · {r.createdAt.slice(0, 10)}
                          </small>
                          <h3>{r.title}</h3>
                          <p>
                            {studentName(r.studentId)} ·{' '}
                            <b dir="ltr">{student(r.studentId)?.profile.studentId}</b>
                          </p>
                        </div>
                        <Badge value={r.status} />
                      </div>
                      <p>{r.description}</p>
                      {r.status === 'pending' ? (
                        <form
                          className="request-actions"
                          onSubmit={(e) => {
                            e.preventDefault()
                            const note = new FormData(e.currentTarget).get('note')
                            const decision = e.nativeEvent.submitter?.value
                            run(() => service.decideRequest(session, r.id, decision, note))
                          }}
                        >
                          <label>
                            ملاحظة القرار
                            <input
                              name="note"
                              maxLength={1000}
                              placeholder="سبب القرار (مطلوب عند الرفض)"
                            />
                          </label>
                          <button
                            className="portal-primary"
                            name="decision"
                            value="approved"
                            type="submit"
                          >
                            قبول
                          </button>
                          <button
                            className="portal-reject"
                            name="decision"
                            value="rejected"
                            type="submit"
                          >
                            رفض
                          </button>
                        </form>
                      ) : (
                        <p className="portal-muted">
                          {r.decisionNote || 'اكتملت مراجعة الطلب.'} · {r.decidedAt?.slice(0, 10)}
                        </p>
                      )}
                    </article>
                  ))}
                </div>
                {!requests.length && <Empty>لا توجد طلبات تطابق خيارات العرض.</Empty>}
              </section>
            )}
            {tab === 'appointments' && !faculty && (
              <>
                <section className="portal-card">
                  <h2>حجز موعد طالب</h2>
                  <form
                    className="appointment-form"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const f = new FormData(e.currentTarget)
                      run(
                        () =>
                          service.scheduleAppointment(
                            session,
                            f.get('student'),
                            f.get('date'),
                            f.get('time'),
                            f.get('subject')
                          ),
                        'تم حجز الموعد وإشعار الطالب.'
                      )
                    }}
                  >
                    <label>
                      الطالب
                      <select name="student" required>
                        {view.students.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.profile.name} · {s.profile.studentId}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      التاريخ
                      <input name="date" type="date" min={riyadhDate()} required />
                    </label>
                    <label>
                      الوقت
                      <input name="time" type="time" required />
                    </label>
                    <label>
                      الموضوع
                      <input name="subject" maxLength={200} required placeholder="موضوع الموعد" />
                    </label>
                    <button className="portal-primary" type="submit">
                      حجز الموعد
                    </button>
                  </form>
                </section>
                <section className="portal-card">
                  <h2>المواعيد المسندة إليك</h2>
                  <Table headings={['الطالب', 'التاريخ', 'الوقت', 'الموضوع', 'الحالة', 'الإجراء']}>
                    {view.appointments.map((a) => (
                      <tr key={a.id}>
                        <td>{studentName(a.studentId)}</td>
                        <td dir="ltr">{a.date}</td>
                        <td>{a.time}</td>
                        <td>{a.subject}</td>
                        <td>
                          <Badge value={a.status} />
                        </td>
                        <td>
                          {a.status === 'scheduled' ? (
                            <div className="inline-edit">
                              <button
                                type="button"
                                onClick={() =>
                                  run(() => service.updateAppointment(session, a.id, 'completed'))
                                }
                              >
                                إتمام
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  run(() => service.updateAppointment(session, a.id, 'cancelled'))
                                }
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </Table>
                  {!view.appointments.length && <Empty>لا توجد مواعيد مسندة إليك.</Empty>}
                </section>
              </>
            )}
            {tab === 'notifications' && (
              <section className="portal-card">
                <h2>الإشعارات</h2>
                {view.notifications
                  .slice()
                  .reverse()
                  .map((n) => (
                    <article className="portal-list-row" key={n.id}>
                      <div>
                        <p>{n.text}</p>
                        <small dir="ltr">{n.createdAt.slice(0, 10)}</small>
                      </div>
                      {n.read ? (
                        <span className="portal-muted">مقروء</span>
                      ) : (
                        <button
                          className="portal-primary"
                          type="button"
                          onClick={() =>
                            run(
                              () => service.markNotification(session, n.id),
                              'تم تحديد الإشعار كمقروء.'
                            )
                          }
                        >
                          تحديد كمقروء
                        </button>
                      )}
                    </article>
                  ))}
                {!view.notifications.length && <Empty>لا توجد إشعارات حاليًا.</Empty>}
              </section>
            )}
            {tab === 'history' && (
              <section className="portal-card">
                <h2>سجل الإجراءات</h2>
                <Table headings={['التاريخ والوقت (الرياض)', 'الإجراء', 'السجل', 'الطالب']}>
                  {view.audit
                    .slice()
                    .reverse()
                    .map((a) => (
                      <tr key={a.id}>
                        <td dir="ltr">
                          {new Intl.DateTimeFormat('en-GB', {
                            timeZone: 'Asia/Riyadh',
                            dateStyle: 'short',
                            timeStyle: 'short',
                          }).format(new Date(a.createdAt))}
                        </td>
                        <td>{a.description}</td>
                        <td dir="ltr">{a.targetId}</td>
                        <td>{a.studentId ? studentName(a.studentId) : '—'}</td>
                      </tr>
                    ))}
                </Table>
                {!view.audit.length && (
                  <Empty>ستظهر هنا الإجراءات التي يتم تنفيذها ضمن صلاحياتك.</Empty>
                )}
              </section>
            )}
            <footer className="student-footer">
              بوابتك الأكاديمية
              <PortalInfo branded={false} />
            </footer>
          </main>
        </div>
        <button
          ref={launcher}
          className="student-ai-button"
          type="button"
          aria-label="فتح مساعد UniGuardian AI"
          aria-expanded={chatOpen}
          onClick={() => setChatOpen(true)}
        >
          <span aria-hidden="true">✦</span>
          <span>UniGuardian AI</span>
        </button>
      </div>
      <StaffChat
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        launcherRef={launcher}
        onAsk={(question) => service.ask(session, question)}
      />
    </div>
  )
}
