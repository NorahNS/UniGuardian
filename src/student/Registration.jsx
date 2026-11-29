import ServicePage, { Stat, Table, Unavailable } from './ServicePage.jsx'
import { dayOrder, sessionsOverlap } from './studentUtils.js'
import { label } from '../academic/labels.js'

// Course registration simulation: current enrollment and the sections offered this semester.
// Read-only. The project has no add/drop workflow, seat limits or prerequisites.
export default function Registration({ data, view, onBack }) {
  const sections = view.portal.sections
  const sorted = (list) =>
    [...list].sort(
      (a, b) => dayOrder.indexOf(a.day) - dayOrder.indexOf(b.day) || a.start.localeCompare(b.start)
    )
  const enrolled = sorted(sections.filter((s) => s.enrolled))
  const offered = sorted(sections.filter((s) => !s.enrolled))
  const credits = enrolled.reduce((n, s) => n + s.credits, 0)
  const conflictWith = (section) => enrolled.find((s) => sessionsOverlap(s, section))
  const guidance = view.requests.filter((r) => r.kind === 'enrollment')

  return (
    <ServicePage title="تسجيل المقررات" onBack={onBack}>
      <div className="sp-stats">
        <Stat label="الفصل الدراسي" value={<span dir="ltr">{view.portal.semester}</span>} />
        <Stat label="المقررات المسجلة" value={enrolled.length} />
        <Stat label="الساعات المسجلة هذا الفصل" value={credits} />
        <Stat
          label="الساعات المتبقية في البرنامج"
          value={data.academic.remainingHours}
          note={`من ${data.academic.totalProgramHours} ساعة`}
        />
      </div>

      <div className="sp-card">
        <h3>مقرراتي المسجلة</h3>
        <Table
          headings={['المقرر', 'الاسم', 'الشعبة', 'الساعات', 'المحاضر', 'الموعد', 'القاعة']}
          caption="المقررات المسجلة"
        >
          {enrolled.map((s) => (
            <tr key={s.id}>
              <td dir="ltr">{s.code}</td>
              <td>{s.name}</td>
              <td>{s.section}</td>
              <td>{s.credits}</td>
              <td>{s.instructor}</td>
              <td>
                {s.day}{' '}
                <bdi dir="ltr">
                  {s.start}–{s.end}
                </bdi>
              </td>
              <td dir="ltr">{s.room}</td>
            </tr>
          ))}
        </Table>
      </div>

      <div className="sp-card">
        <h3>الشعب الأخرى المطروحة هذا الفصل</h3>
        {offered.length ? (
          <Table
            headings={['المقرر', 'الاسم', 'الشعبة', 'الساعات', 'المحاضر', 'الموعد', 'ملاحظة']}
            caption="الشعب المطروحة"
          >
            {offered.map((s) => {
              const clash = conflictWith(s)
              const sameCourse = enrolled.find((e) => e.code === s.code)
              return (
                <tr key={s.id}>
                  <td dir="ltr">{s.code}</td>
                  <td>{s.name}</td>
                  <td>{s.section}</td>
                  <td>{s.credits}</td>
                  <td>{s.instructor}</td>
                  <td>
                    {s.day}{' '}
                    <bdi dir="ltr">
                      {s.start}–{s.end}
                    </bdi>
                  </td>
                  <td>
                    {sameCourse ? (
                      <span className="sp-badge overdue">مسجّل في شعبة أخرى من المقرر</span>
                    ) : clash ? (
                      <span className="sp-badge overdue">
                        تعارض مع <bdi dir="ltr">{clash.code}</bdi>
                      </span>
                    ) : (
                      <span className="sp-badge submitted">لا يوجد تعارض في الجدول</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </Table>
        ) : (
          <p className="sp-muted">لا توجد شعب أخرى مطروحة.</p>
        )}
        <Unavailable>
          هذه الصفحة للعرض فقط: لا تتوفر في بيانات المشروع إضافة أو حذف المقررات، ولا الطاقة
          الاستيعابية للشعب، ولا المتطلبات السابقة، ولا فترات التسجيل. يُحسب التعارض من أيام وأوقات
          الشعب المسجّلة فقط.
        </Unavailable>
      </div>

      <div className="sp-card">
        <h3>طلبات الإرشاد في التسجيل</h3>
        {guidance.length ? (
          <Table headings={['الرقم', 'الطلب', 'الحالة', 'القرار']} caption="طلبات الإرشاد">
            {guidance.map((r) => (
              <tr key={r.id}>
                <td dir="ltr">{r.id}</td>
                <td>{r.title}</td>
                <td>
                  <span className={'sp-badge ' + r.status}>{label(r.status)}</span>
                </td>
                <td>{r.decisionNote || '—'}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="sp-muted">لا توجد طلبات إرشاد تسجيل مسجّلة لك.</p>
        )}
        <Unavailable>
          تقديم طلب جديد من هذه الصفحة غير مدعوم؛ تُعالج الطلبات الموجودة من شؤون الطلاب.
        </Unavailable>
      </div>
    </ServicePage>
  )
}
