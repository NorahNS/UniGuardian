import { useEffect, useRef, useState } from 'react'
import { academicTransactions, profileLabels } from './academic/display.js'
import StudentChat from './StudentChat.jsx'
import PortalInfo from './PortalInfo.jsx'
import Blackboard from './student/Blackboard.jsx'
import Registration from './student/Registration.jsx'
import Records from './student/Records.jsx'
import Calendar from './student/Calendar.jsx'
import { riyadhDate } from './academic/date.js'
import './StudentDashboard.css'

function Icon({ kind, ...props }) {
  const paths = {
    cap: 'M2 8 12 3l10 5-10 5L2 8Zm4 3v6c4 3 8 3 12 0v-6M22 8v8',
    book: 'M12 5v15M3 4c4-1 6 0 9 1 3-1 5-2 9-1v15c-4-1-6 0-9 1-3-1-5-2-9-1V4Z',
    building: 'M5 21V3h14v18M3 21h18M9 7h1m4 0h1M9 11h1m4 0h1M10 21v-6h4v6',
    clock: 'M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
    screen: 'M3 4h18v13H3V4Zm9 13v4m-5 0h10',
    globe: 'M2 12h20M12 2c6 5 6 15 0 20-6-5-6-15 0-20Zm10 10a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
    card: 'M3 5h18v14H3V5Zm11 5h4m-4 4h4M6 15h5m-1-5a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
    mail: 'M3 5h18v14H3V5Zm0 1 9 7 9-7',
    calendar: 'M3 5h18v16H3V5Zm4-3v6m10-6v6M3 10h18M7 14h2m4 0h2m-8 3h2m4 0h2',
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d={paths[kind] || paths.book} />
    </svg>
  )
}

function GpaCard({ label, value, scale }) {
  const radius = 48
  const length = 2 * Math.PI * radius
  return (
    <section className="gpa-card" aria-label={`${label}: ${value} من ${scale}`}>
      <h3>{label}</h3>
      <div className="gpa-ring">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r={radius} className="ring-track" />
          <circle
            cx="60"
            cy="60"
            r={radius}
            className="ring-value"
            strokeDasharray={length}
            strokeDashoffset={length * (1 - value / scale)}
          />
        </svg>
        <div>
          <strong>{value.toFixed(2)}</strong>
          <small>من {scale.toFixed(1)}</small>
        </div>
      </div>
    </section>
  )
}
// [icon, label, internal simulation page]. A null page means no simulation exists for the service.
const systems = [
  ['screen', 'بانر - الخدمات الذاتية', 'records'],
  ['globe', 'البلاك بورد', 'blackboard'],
  ['card', 'تسجيل المقررات', 'registration'],
  ['mail', 'البريد الإلكتروني', null],
  ['calendar', 'التقويم الأكاديمي', 'calendar'],
  ['book', 'المصادر المعرفية', null],
]
const pages = {
  records: Records,
  blackboard: Blackboard,
  registration: Registration,
  calendar: Calendar,
}
// The current page lives in the URL hash (#/blackboard) so refresh and the back button work.
const readPage = () => {
  const name = window.location.hash.startsWith('#/') ? window.location.hash.slice(2) : ''
  return Object.hasOwn(pages, name) ? name : ''
}

export default function StudentDashboard({ onLogout, data, view, onAsk }) {
  const { profile, academic } = data
  const [chatOpen, setChatOpen] = useState(false)
  const [selectedSystem, setSelectedSystem] = useState('')
  const launcher = useRef(null)
  const [page, setPage] = useState(readPage)
  useEffect(() => {
    const sync = () => setPage(readPage())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [page])
  const go = (name) => {
    window.location.assign(name ? '#/' + name : '#overview')
  }
  const Page = pages[page]
  const translate = (value) => profileLabels[value] || value
  return (
    <div className="student-dashboard" dir="rtl">
      <div inert={chatOpen}>
        <header className="student-topbar">
          <a href="#overview" aria-label="الصفحة الرئيسية">
            <span className="project-wordmark" lang="en" dir="ltr">UniGuardian AI</span>
          </a>
          <nav aria-label="التنقل الرئيسي">
            <a href="#overview">الصفحة الرئيسية</a>
            <a href="#systems">الخدمات الإلكترونية</a>
            <button type="button" onClick={() => setChatOpen(true)}>
              مساعدي الأكاديمي
            </button>
          </nav>
          <div className="student-user">
            <span className="mini-avatar" aria-hidden="true">
              S
            </span>
            <span>
              <b dir="ltr">{profile.name}</b>
              <small dir="ltr">{profile.studentId}</small>
            </span>
          </div>
          <button className="logout-button" type="button" onClick={onLogout}>
            خروج ↪
          </button>
        </header>
        <main className="student-content" id="overview">
          {Page ? (
            <Page data={data} view={view} today={riyadhDate()} onBack={() => go('')} />
          ) : (
            <>
              <h1 className="visually-hidden">نظرة عامة على الملف الأكاديمي</h1>
              <div className="student-overview">
                <section className="student-profile" aria-labelledby="profile-name">
                  <span className="profile-badge">الملف الأكاديمي</span>
                  <div className="student-avatar" aria-hidden="true">
                    <Icon kind="cap" />
                  </div>
                  <h2 id="profile-name" dir="ltr">
                    {profile.name}
                  </h2>
                  <p className="profile-id" dir="ltr">
                    {profile.studentId}
                  </p>
                  <p className="profile-semester" dir="ltr">
                    {data.semester}
                  </p>
                  <dl>
                    {[
                      ['التخصص', translate(profile.major)],
                      ['سنة الالتحاق', profile.entryYear],
                      ['الحالة الأكاديمية', translate(profile.academicStatus)],
                      ['نوع الدراسة', translate(profile.studyType)],
                      ['المركز التعليمي', translate(profile.learningCenter)],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="profile-note">بوابة الطالب · UniGuardian AI</p>
                </section>
                <div className="student-summary">
                  <section className="student-stats" aria-label="الحالة الدراسية">
                    {[
                      ['cap', 'الحالة الأكاديمية', translate(profile.academicStatus)],
                      ['book', 'نوع الدراسة', translate(profile.studyType)],
                      ['building', 'المركز التعليمي', translate(profile.learningCenter)],
                    ].map(([icon, label, value]) => (
                      <div className="student-stat" key={label}>
                        <span className="stat-icon">
                          <Icon kind={icon} />
                        </span>
                        <div>
                          <span>{label}</span>
                          <strong>{value}</strong>
                        </div>
                      </div>
                    ))}
                  </section>
                  <section className="student-stats" aria-label="الساعات الأكاديمية">
                    {[
                      ['book', 'الساعات المجتازة', academic.completedHours],
                      ['building', 'الساعات المتبقية', academic.remainingHours],
                      ['clock', 'ساعات البرنامج', academic.totalProgramHours],
                    ].map(([icon, label, value]) => (
                      <div className="student-stat" key={label}>
                        <span className="stat-icon">
                          <Icon kind={icon} />
                        </span>
                        <div>
                          <span>{label}</span>
                          <strong>{value}</strong>
                        </div>
                      </div>
                    ))}
                  </section>
                  <section className="student-transactions" aria-label="المعاملات الأكاديمية">
                    <div className="transactions-grid">
                      {academicTransactions.map((t) => (
                        <div key={t.label}>
                          <span>{t.label}</span>
                          <strong aria-label={t.count === null ? 'غير متوفر' : String(t.count)}>
                            {t.count ?? '—'}
                          </strong>
                        </div>
                      ))}
                    </div>
                    <p>— أعداد المعاملات غير متوفرة حاليًا</p>
                  </section>
                  <div className="student-gpa">
                    <GpaCard
                      label="المعدل التراكمي"
                      value={academic.cumulativeGPA}
                      scale={academic.gpaScale}
                    />
                    <GpaCard
                      label="المعدل الفصلي"
                      value={academic.semesterGPA}
                      scale={academic.gpaScale}
                    />
                  </div>
                </div>
              </div>
              <section className="student-systems" id="systems" aria-labelledby="systems-title">
                <h3 id="systems-title">الأنظمة الإلكترونية</h3>
                <div className="systems-grid">
                  {systems.map(([icon, label, target]) => (
                    <button
                      type="button"
                      className="system-card"
                      key={label}
                      onClick={() => (target ? go(target) : setSelectedSystem(label))}
                    >
                      <span>
                        <Icon kind={icon} />
                      </span>
                      <strong>{label}</strong>
                      <small className={target ? 'tag-live' : undefined}>
                        {target ? 'محاكاة داخلية' : 'غير متاح'}
                      </small>
                    </button>
                  ))}
                </div>
                {selectedSystem && (
                  <div className="system-notice" role="status">
                    <span>
                      <b>{selectedSystem}:</b> رابط الخدمة غير متاح حاليًا. يمكنك الاستعانة بمساعدك
                      الأكاديمي للاطلاع على معلوماتك الدراسية.
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedSystem('')}
                      aria-label="إغلاق إشعار الخدمة"
                    >
                      ×
                    </button>
                  </div>
                )}
              </section>
            </>
          )}
          <footer className="student-footer">
            UniGuardian AI · بوابتك الأكاديمية
            <PortalInfo />
          </footer>
        </main>
        <button
          ref={launcher}
          className="student-ai-button"
          type="button"
          aria-label="فتح مساعد UniGuardian AI"
          aria-expanded={chatOpen}
          onClick={() => setChatOpen(!chatOpen)}
        >
          <span aria-hidden="true">✦</span>
          <span>UniGuardian AI</span>
        </button>
      </div>
      <StudentChat
        data={data}
        onAsk={onAsk}
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        launcherRef={launcher}
      />
    </div>
  )
}
