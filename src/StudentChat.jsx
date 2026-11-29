import { useEffect, useRef, useState } from 'react'
import { calculateScenario, gradePoints } from './gpa.js'
import useAcademicChat from './useAcademicChat.js'
import ChatBadge from './ChatBadge.jsx'

function ScenarioCalculator({ data }) {
  const [grades, setGrades] = useState({})
  const ready = data.courses.every((c) => Object.hasOwn(grades, c.code))
  const result = ready ? calculateScenario(data, grades) : null
  return (
    <section className="scenario" aria-label="حاسبة المعدل المتوقع">
      <h3>حاسبة المعدل المتوقع · 4.0</h3>
      <p>يمكن اختيار التقدير المتوقع لكل مقرر للاطلاع على المعدل المتوقع.</p>
      <details className="calculation-details">
        <summary>طريقة الحساب والافتراضات</summary>
        <p>
          تُضاف ساعات المقررات إلى الساعات المجتازة باعتبارها ساعات جديدة، دون إعادة مقررات. يُحسب
          التراكمي بقسمة مجموع نقاط الجودة السابقة والمتوقعة على مجموع الساعات.
        </p>
        <p className="grade-policy">
          نقاط التقديرات المستخدمة:{' '}
          {Object.entries(gradePoints)
            .map(([g, p]) => `${g}=${p}`)
            .join(' · ')}
        </p>
      </details>
      {data.courses.map((c) => (
        <label key={c.code}>
          <span dir="ltr">
            {c.code} · {c.credits} ساعات
          </span>
          <select
            value={grades[c.code] ?? ''}
            onChange={(e) => setGrades({ ...grades, [c.code]: e.target.value })}
          >
            <option value="" disabled>
              اختيار التقدير
            </option>
            {Object.keys(gradePoints).map((g) => (
              <option key={g} value={g}>
                {g} ({gradePoints[g]})
              </option>
            ))}
          </select>
        </label>
      ))}
      <div className="scenario-result" aria-live="polite">
        {result ? (
          <>
            <strong>الفصلي المتوقع: {result.semesterGPA.toFixed(2)} / 4</strong>
            <strong>التراكمي المتوقع: {result.cumulativeGPA.toFixed(2)} / 4</strong>
            <span dir="ltr">
              ({data.academic.completedQualityPoints} + {result.qualityPoints}) ÷ (
              {data.academic.completedHours} + {result.hours})
            </span>
            <small>التقدير المتوقع بناءً على الدرجات المدخلة؛ لا يُعد معدلًا رسميًا.</small>
          </>
        ) : (
          'يلزم اختيار تقدير كل مقرر لعرض المعدل المتوقع.'
        )}
      </div>
    </section>
  )
}

export default function StudentChat({ open, onClose, launcherRef, data, onAsk }) {
  const [calculator, setCalculator] = useState(false)
  const panel = useRef(null)
  const field = useRef(null)
  const end = useRef(null)
  const { messages, input, setInput, pending, send } = useAcademicChat(
    onAsk,
    `مرحبًا ${data.profile.name.startsWith('Sara') ? 'سارة' : data.profile.name.split(' ')[0]}، كيف أقدر أساعدك اليوم؟ يمكنك سؤالي عن مقرراتك ودرجاتك ومواعيدك بالعربية أو الإنجليزية، أو حساب معدلك المتوقع.`,
    field
  )
  useEffect(() => {
    if (open) (field.current || panel.current?.querySelector('button'))?.focus()
  }, [open])
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: 'nearest' })
  }, [messages, open])
  function close() {
    onClose()
    requestAnimationFrame(() => launcherRef.current?.focus())
  }
  function keydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
    if (event.key !== 'Tab') return
    const items = panel.current.querySelectorAll('button:not(:disabled), input, select')
    const first = items[0],
      last = items[items.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }
  if (!open) return null
  return (
    <section
      ref={panel}
      className="student-chat"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chat-title"
      onKeyDown={keydown}
      dir="rtl"
    >
      <header className="chat-header">
        <div>
          <strong id="chat-title">✦ UniGuardian AI</strong>
          <small>مساعدك الأكاديمي الذكي</small>
        </div>
        <button type="button" onClick={close} aria-label="إغلاق المساعد">
          ×
        </button>
      </header>
      <div className="chat-tabs">
        <button type="button" aria-pressed={!calculator} onClick={() => setCalculator(false)}>
          المحادثة
        </button>
        <button type="button" aria-pressed={calculator} onClick={() => setCalculator(true)}>
          حاسبة المعدل المتوقع
        </button>
      </div>
      <div className="chat-scroll">
        {calculator ? (
          <ScenarioCalculator data={data} />
        ) : (
          <>
            <div className="chat-messages" role="log" aria-live="polite" aria-relevant="additions">
              {messages.map((m, i) => (
                <div className={`chat-message ${m.role}`} key={i}>
                  <small>{m.role === 'user' ? 'أنت' : 'UniGuardian AI'}</small>
                  <ChatBadge message={m} />
                  <p dir="auto">{m.text}</p>
                </div>
              ))}
            </div>
            {pending && (
              <p className="chat-message assistant" role="status">
                جارٍ إعداد الرد…
              </p>
            )}
            <div className="chat-suggestions">
              {[
                'الواجبات القادمة',
                'حضور CS477',
                'درجات الاختبارات',
                'لو حصلت على A في كل المقررات',
              ].map((q) => (
                <button key={q} type="button" disabled={pending} onClick={() => send(q)}>
                  {q}
                </button>
              ))}
            </div>
            <div ref={end} />
          </>
        )}
      </div>
      {!calculator && (
        <form
          className="chat-form"
          onSubmit={(e) => {
            e.preventDefault()
            send(input)
          }}
        >
          <label className="visually-hidden" htmlFor="chat-input">
            سؤالك للمساعد
          </label>
          <input
            ref={field}
            id="chat-input"
            dir="auto"
            maxLength={1000}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="سؤالك عن بياناتك الأكاديمية…"
            autoComplete="off"
          />
          <button type="submit" disabled={pending || !input.trim()}>
            إرسال
          </button>
        </form>
      )}
    </section>
  )
}
