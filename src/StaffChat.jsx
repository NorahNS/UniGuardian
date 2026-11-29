import { useEffect, useRef } from 'react'
import useAcademicChat from './useAcademicChat.js'
import ChatBadge from './ChatBadge.jsx'
export default function StaffChat({ open, onClose, launcherRef, onAsk }) {
  const panel = useRef(null),
    field = useRef(null),
    end = useRef(null)
  const { messages, input, setInput, pending, send } = useAcademicChat(
    onAsk,
    'مرحبًا، أنا مساعدك الأكاديمي الذكي. كيف أقدر أساعدك اليوم؟',
    field
  )
  useEffect(() => {
    if (open) field.current?.focus()
  }, [open])
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: 'nearest' })
  }, [open, messages])
  function close() {
    onClose()
    requestAnimationFrame(() => launcherRef.current?.focus())
  }
  function keyboard(e) {
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    }
    if (e.key !== 'Tab') return
    const items = [...panel.current.querySelectorAll('button:not(:disabled), input')]
    const first = items[0],
      last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }
  if (!open) return null
  return (
    <section
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-chat-title"
      className="student-chat"
      onKeyDown={keyboard}
    >
      <header className="chat-header">
        <div>
          <strong id="staff-chat-title">✦ UniGuardian AI</strong>
          <small>مساعدك الأكاديمي الذكي</small>
        </div>
        <button type="button" onClick={close} aria-label="إغلاق المساعد">
          ×
        </button>
      </header>
      <div className="chat-scroll">
        <div className="chat-messages" role="log" aria-live="polite" aria-relevant="additions">
          {messages.map((m, i) => (
            <div key={i} className={'chat-message ' + m.role}>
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
          {['الطلبات المعلقة', 'الإشعارات', 'الطلاب'].map((q) => (
            <button key={q} type="button" disabled={pending} onClick={() => send(q)}>
              {q}
            </button>
          ))}
        </div>
        <div ref={end} />
      </div>
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault()
          send(input)
        }}
      >
        <label className="visually-hidden" htmlFor="staff-chat-input">
          سؤالك للمساعد
        </label>
        <input
          id="staff-chat-input"
          ref={field}
          dir="auto"
          value={input}
          maxLength={1000}
          onChange={(e) => setInput(e.target.value)}
          placeholder="كيف أقدر أساعدك؟"
        />
        <button type="submit" disabled={pending || !input.trim()}>
          إرسال
        </button>
      </form>
    </section>
  )
}
