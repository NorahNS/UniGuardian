import ServicePage, { Stat, Table, Unavailable } from './ServicePage.jsx'
import { percent } from './studentUtils.js'
import { label } from '../academic/labels.js'
import { profileLabels } from '../academic/display.js'

// Academic records simulation: GPA, credit hours and progress from the stored baseline summary.
export default function Records({ data, view, onBack }) {
  const { profile, academic } = data
  const progress = percent(academic.completedHours, academic.totalProgramHours)
  const currentCredits = data.courses.reduce((n, c) => n + c.credits, 0)
  const tr = (value) => profileLabels[value] || value

  return (
    <ServicePage title="السجل الأكاديمي" onBack={onBack}>
      <div className="sp-stats">
        <Stat
          label="المعدل التراكمي"
          value={academic.cumulativeGPA.toFixed(2)}
          note={`من ${academic.gpaScale}`}
        />
        <Stat
          label="المعدل الفصلي"
          value={academic.semesterGPA.toFixed(2)}
          note={`من ${academic.gpaScale}`}
        />
        <Stat label="الساعات المجتازة" value={academic.completedHours} />
        <Stat label="نقاط الجودة" value={academic.completedQualityPoints} />
      </div>

      <div className="sp-card">
        <h3>التقدم في البرنامج</h3>
        <div className="sp-attendance">
          <strong>{progress}٪</strong>
          <span>
            أنجزت {academic.completedHours} من {academic.totalProgramHours} ساعة، وتبقى{' '}
            {academic.remainingHours} ساعة
          </span>
          <div className="sp-bar" aria-hidden="true">
            <i style={{ width: progress + '%' }} />
          </div>
        </div>
        <p className="sp-muted" dir="auto">
          المعدل التراكمي = نقاط الجودة ÷ الساعات المجتازة = {academic.completedQualityPoints} ÷{' '}
          {academic.completedHours} ={' '}
          {(academic.completedQualityPoints / academic.completedHours).toFixed(2)}
        </p>
        <dl className="sp-facts">
          <div>
            <dt>الاسم</dt>
            <dd dir="auto">{profile.name}</dd>
          </div>
          <div>
            <dt>الرقم الجامعي</dt>
            <dd dir="ltr">{profile.studentId}</dd>
          </div>
          <div>
            <dt>التخصص</dt>
            <dd>{tr(profile.major)}</dd>
          </div>
          <div>
            <dt>سنة الالتحاق</dt>
            <dd>{profile.entryYear}</dd>
          </div>
          <div>
            <dt>الحالة الأكاديمية</dt>
            <dd>{tr(profile.academicStatus)}</dd>
          </div>
          <div>
            <dt>المركز التعليمي</dt>
            <dd>{tr(profile.learningCenter)}</dd>
          </div>
        </dl>
        <Unavailable>
          المعدلات والساعات أعلاه ملخّص مخزَّن في قاعدة البيانات؛ لا يتوفر سجل تاريخي لدرجات
          المقررات السابقة، ولا تتغير هذه القيم عند تعديل درجة الاختبار النصفي.
        </Unavailable>
      </div>

      <div className="sp-card">
        <h3>مقررات الفصل الحالي ({view.portal.semester})</h3>
        <Table
          headings={['المقرر', 'الاسم', 'الساعات', 'الاختبار النصفي', 'النسبة']}
          caption="مقررات الفصل الحالي"
        >
          {data.courses.map((c) => (
            <tr key={c.code}>
              <td dir="ltr">{c.code}</td>
              <td>{c.name}</td>
              <td>{c.credits}</td>
              <td>
                {c.midterm.score} / {c.midterm.outOf}
              </td>
              <td>{percent(c.midterm.score, c.midterm.outOf)}٪</td>
            </tr>
          ))}
        </Table>
        <p className="sp-muted">
          مجموع ساعات الفصل الحالي: {currentCredits} (قيد الدراسة، ولا تُحتسب ضمن الساعات المجتازة
          قبل رصد النتيجة النهائية).
        </p>
      </div>

      <div className="sp-card">
        <h3>طلباتي الأكاديمية</h3>
        {view.requests.length ? (
          <Table
            headings={['الرقم', 'النوع', 'الطلب', 'الحالة', 'القرار']}
            caption="الطلبات الأكاديمية"
          >
            {view.requests.map((r) => (
              <tr key={r.id}>
                <td dir="ltr">{r.id}</td>
                <td>{label(r.kind)}</td>
                <td>{r.title}</td>
                <td>
                  <span className={'sp-badge ' + r.status}>{label(r.status)}</span>
                </td>
                <td>{r.decisionNote || '—'}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="sp-muted">لا توجد طلبات مسجّلة.</p>
        )}
      </div>
    </ServicePage>
  )
}
