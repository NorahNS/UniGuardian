import ServicePage, { Table, Unavailable } from './ServicePage.jsx'
import { assignmentState, dayOrder, stateLabels, weekday } from './studentUtils.js'
import { label } from '../academic/labels.js'

// Academic calendar simulation. It lists only dates that exist in the project data:
// assignment due dates, scheduled student appointments and the weekly class timetable.
export default function Calendar({ data, view, today, onBack }) {
  const events = [
    ...data.courses.flatMap((c) =>
      c.assignments.map((a) => ({
        key: 'a-' + c.code + a.title,
        date: a.dueDate,
        time: null,
        kind: 'assignment',
        title: `${c.code} · ${a.title}`,
        state: assignmentState(a, today),
      }))
    ),
    ...view.appointments.map((a) => ({
      key: 'p-' + a.id,
      date: a.date,
      time: a.time,
      kind: 'appointment',
      title: a.subject,
      state: a.status,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''))
  const upcoming = events.filter((e) => e.date >= today)
  const past = events.filter((e) => e.date < today).reverse()
  const timetable = view.portal.sections
    .filter((s) => s.enrolled)
    .sort(
      (a, b) => dayOrder.indexOf(a.day) - dayOrder.indexOf(b.day) || a.start.localeCompare(b.start)
    )

  const stateText = (e) => (e.kind === 'assignment' ? stateLabels[e.state] : label(e.state))
  const rows = (list) =>
    list.map((e) => (
      <tr key={e.key} className={e.date === today ? 'sp-today' : undefined}>
        <td dir="ltr">{e.date}</td>
        <td>{weekday(e.date)}</td>
        <td dir="ltr">{e.time || '—'}</td>
        <td>{e.kind === 'assignment' ? 'موعد تسليم' : 'موعد إرشاد'}</td>
        <td dir="auto">{e.title}</td>
        <td>
          <span className={'sp-badge ' + e.state}>{stateText(e)}</span>
        </td>
      </tr>
    ))
  const headings = ['التاريخ', 'اليوم', 'الوقت', 'النوع', 'التفاصيل', 'الحالة']

  return (
    <ServicePage title="التقويم الأكاديمي" onBack={onBack}>
      <p className="sp-muted">
        تاريخ اليوم (الرياض): <b dir="ltr">{today}</b> · الفصل الدراسي:{' '}
        <b dir="ltr">{view.portal.semester}</b>
      </p>

      <div className="sp-card">
        <h3>الأحداث القادمة</h3>
        {upcoming.length ? (
          <Table headings={headings} caption="الأحداث القادمة">
            {rows(upcoming)}
          </Table>
        ) : (
          <p className="sp-muted">لا توجد أحداث قادمة مسجّلة بعد تاريخ اليوم.</p>
        )}
      </div>

      <div className="sp-card">
        <h3>الجدول الأسبوعي للمحاضرات</h3>
        <Table headings={['اليوم', 'الوقت', 'المقرر', 'الاسم', 'القاعة']} caption="الجدول الأسبوعي">
          {timetable.map((s) => (
            <tr key={s.id}>
              <td>{s.day}</td>
              <td dir="ltr">
                {s.start}–{s.end}
              </td>
              <td dir="ltr">{s.code}</td>
              <td>{s.name}</td>
              <td dir="ltr">{s.room}</td>
            </tr>
          ))}
        </Table>
      </div>

      <div className="sp-card">
        <h3>أحداث سابقة</h3>
        {past.length ? (
          <Table headings={headings} caption="الأحداث السابقة">
            {rows(past)}
          </Table>
        ) : (
          <p className="sp-muted">لا توجد أحداث سابقة.</p>
        )}
        <Unavailable>
          التواريخ الرسمية للفصل (بداية ونهاية الدراسة، فترات التسجيل، الاختبارات النهائية،
          الإجازات) غير مسجّلة في بيانات المشروع، لذلك لا تُعرض ولم تُنشأ بيانات بديلة عنها. تظهر
          هنا فقط مواعيد التسليم والمواعيد الإرشادية والجدول الأسبوعي المخزّنة في قاعدة البيانات.
        </Unavailable>
      </div>
    </ServicePage>
  )
}
