import { useState } from 'react'
import ServicePage, { Stat, Table, Unavailable } from './ServicePage.jsx'
import { assignmentState, percent, stateLabels } from './studentUtils.js'

// Blackboard simulation: courses, assignments, grades and attendance for the logged-in student.
export default function Blackboard({ data, view, today, onBack }) {
  const [selected, setSelected] = useState(data.courses[0]?.code)
  const scheduleOf = (code) => view.portal.sections.find((s) => s.enrolled && s.code === code)
  const course = data.courses.find((c) => c.code === selected) || data.courses[0]
  const all = data.courses.flatMap((c) => c.assignments.map((a) => assignmentState(a, today)))
  const attended = data.courses.reduce((n, c) => n + c.attendance.attended, 0)
  const total = data.courses.reduce((n, c) => n + c.attendance.total, 0)
  const section = course && scheduleOf(course.code)
  const recent = [...view.notifications]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5)

  return (
    <ServicePage title="بلاك بورد — مقرراتي" onBack={onBack}>
      <div className="sp-stats">
        <Stat label="المقررات المسجلة" value={data.courses.length} />
        <Stat label="واجبات غير مسلّمة" value={all.filter((s) => s !== 'submitted').length} />
        <Stat label="واجبات متأخرة" value={all.filter((s) => s === 'overdue').length} />
        <Stat
          label="نسبة الحضور الإجمالية"
          value={total ? percent(attended, total) + '٪' : '—'}
          note={`${attended} / ${total} محاضرة`}
        />
      </div>

      <div className="sp-course-list" role="group" aria-label="اختيار المقرر">
        {data.courses.map((c) => (
          <button
            type="button"
            key={c.code}
            className="sp-course"
            aria-pressed={c.code === course?.code}
            onClick={() => setSelected(c.code)}
          >
            <b dir="ltr">{c.code}</b>
            <span>{c.name}</span>
            <small>{c.credits} ساعات</small>
          </button>
        ))}
      </div>

      {course && (
        <div className="sp-card" aria-live="polite">
          <h3>
            <span dir="ltr">{course.code}</span> · {course.name}
          </h3>
          <dl className="sp-facts">
            <div>
              <dt>المحاضر</dt>
              <dd>{course.instructor}</dd>
            </div>
            <div>
              <dt>الشعبة</dt>
              <dd>{section ? section.section : '—'}</dd>
            </div>
            <div>
              <dt>الموعد</dt>
              <dd>
                {section ? (
                  <>
                    {section.day}{' '}
                    <bdi dir="ltr">
                      {section.start}–{section.end}
                    </bdi>
                  </>
                ) : (
                  '—'
                )}
              </dd>
            </div>
            <div>
              <dt>القاعة</dt>
              <dd dir="ltr">{section ? section.room : '—'}</dd>
            </div>
          </dl>

          <h4>الدرجات</h4>
          <Table headings={['التقييم', 'الدرجة', 'من', 'النسبة']} caption="درجات المقرر">
            <tr>
              <td>الاختبار النصفي</td>
              <td>{course.midterm.score}</td>
              <td>{course.midterm.outOf}</td>
              <td>{percent(course.midterm.score, course.midterm.outOf)}٪</td>
            </tr>
            {course.assignments
              .filter((a) => a.score !== undefined)
              .map((a) => (
                <tr key={a.title}>
                  <td>{a.title}</td>
                  <td>{a.score}</td>
                  <td>{a.outOf}</td>
                  <td>{percent(a.score, a.outOf)}٪</td>
                </tr>
              ))}
          </Table>
          <Unavailable>
            الدرجة النهائية وأوزان التقييم غير مسجّلة في بيانات المشروع، لذلك لا تُعرض.
          </Unavailable>

          <h4>الواجبات</h4>
          <Table headings={['الواجب', 'تاريخ التسليم', 'الحالة', 'الدرجة']} caption="واجبات المقرر">
            {course.assignments.map((a) => {
              const state = assignmentState(a, today)
              return (
                <tr key={a.title}>
                  <td dir="auto">{a.title}</td>
                  <td dir="ltr">{a.dueDate}</td>
                  <td>
                    <span className={'sp-badge ' + state}>{stateLabels[state]}</span>
                  </td>
                  <td>{a.score !== undefined ? `${a.score} / ${a.outOf}` : '—'}</td>
                </tr>
              )
            })}
          </Table>
          <p className="sp-muted">
            الموعد النهائي مسجّل كتاريخ فقط (بدون وقت). حالة «متأخر» تُحسب من تاريخ اليوم بتوقيت
            الرياض ({today}).
          </p>

          <h4>الحضور</h4>
          <div className="sp-attendance">
            <strong>{percent(course.attendance.attended, course.attendance.total)}٪</strong>
            <span>
              حضرت {course.attendance.attended} من {course.attendance.total} محاضرة، وغيابك{' '}
              {course.attendance.total - course.attendance.attended}
            </span>
            <div className="sp-bar" aria-hidden="true">
              <i
                style={{
                  width: percent(course.attendance.attended, course.attendance.total) + '%',
                }}
              />
            </div>
          </div>
        </div>
      )}

      <div className="sp-card">
        <h3>آخر الإشعارات</h3>
        {recent.length ? (
          <ul className="sp-list">
            {recent.map((n) => (
              <li key={n.id}>
                <span>{n.text}</span>
                <small dir="ltr">{n.createdAt.slice(0, 10)}</small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="sp-muted">لا توجد إشعارات.</p>
        )}
        <Unavailable>
          المحتوى التعليمي والإعلانات والملفات غير موجودة في بيانات المشروع؛ تعرض هذه الصفحة الدرجات
          والواجبات والحضور المسجّلة فقط.
        </Unavailable>
      </div>
    </ServicePage>
  )
}
