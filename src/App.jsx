import { useEffect, useState, useSyncExternalStore } from 'react'
import './App.css'
import StudentDashboard from './StudentDashboard'
import PortalInfo from './PortalInfo.jsx'
import FacultyDashboard from './FacultyDashboard.jsx'
import StudentAffairsDashboard from './StudentAffairsDashboard.jsx'
import { remoteAcademicService as academicService } from './apiClient.js'

function App() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(true)
  const revision = useSyncExternalStore(academicService.subscribe, academicService.getVersion)
  const session = academicService.getSession()
  useEffect(() => {
    academicService
      .restore()
      .catch((error) => setMessage(error.message))
      .finally(() => setBusy(false))
  }, [])

  async function handleLogin(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      await academicService.login(username, password)
      setMessage('')
      setPassword('')
    } catch (error) {
      setMessage(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    try {
      await academicService.logout()
      setUsername('')
      setMessage('')
    } catch (error) {
      setMessage(error.message)
    }
  }
  if (session) {
    const view = academicService.view(session)
    if (session.role === 'student')
      return (
        <StudentDashboard
          key={session.userId}
          data={view.studentData}
          view={view}
          onAsk={(q) => academicService.ask(session, q)}
          onLogout={logout}
        />
      )
    const props = { session, view, service: academicService, onLogout: logout, revision }
    return session.role === 'faculty' ? (
      <FacultyDashboard key={session.userId} {...props} />
    ) : (
      <StudentAffairsDashboard key={session.userId} {...props} />
    )
  }

  // University login page
  return (
    <main className="login-page" dir="rtl">
      <div className="login-card">
        <div className="demo-label">بوابتك الأكاديمية</div>

        <header className="login-header">
          <span className="project-wordmark" lang="en" dir="ltr">UniGuardian AI</span>
          <span className="language-button">ع / EN</span>
        </header>

        <h1>تسجيل الدخول</h1>

        <p className="welcome-text">مرحبًا بك، اختر طريقة الدخول المناسبة لك</p>

        <div className="nafath-button" aria-disabled="true">
          الدخول عبر نفاذ
        </div>

        <div className="separator">
          <span>أو</span>
        </div>

        <form onSubmit={handleLogin}>
          <label htmlFor="username">الرقم الجامعي أو الوظيفي</label>

          <input
            id="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="s2300147 / f1001 / emp2001"
            autoComplete="username"
            aria-describedby="account-format"
            required
          />

          <small id="account-format" style={{ color: '#64748b', fontSize: 11 }}>
            طالب: s ثم الرقم الجامعي · هيئة التدريس: f ثم 4 أرقام · شؤون الطلاب: emp ثم 4 أرقام
          </small>

          <label htmlFor="password">كلمة المرور</label>

          <input
            id="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="أدخل كلمة المرور"
            autoComplete="current-password"
            required
          />

          <div className="login-options">
            <span>نسيت كلمة المرور؟</span>
            <span>تذكرني على هذا الجهاز</span>
          </div>

          <button className="submit-button" type="submit" disabled={busy} aria-busy={busy}>
            {busy ? 'جارٍ الاتصال…' : 'تسجيل الدخول'}
          </button>
        </form>

        {message && (
          <p className="login-message" role="alert">
            {message}
          </p>
        )}

        <div className="login-footer">
          UniGuardian AI — رحلتك الأكاديمية تبدأ هنا
          <PortalInfo />
        </div>
      </div>
    </main>
  )
}

export default App
