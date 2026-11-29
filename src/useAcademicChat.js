import { useRef, useState } from 'react'
import { remoteAcademicService } from './apiClient.js'

export default function useAcademicChat(onAsk, welcome, field) {
  const [messages, setMessages] = useState(() => [
    { role: 'assistant', text: welcome },
    ...remoteAcademicService.getHistory(),
  ])
  const [input, setInput] = useState('')
  const [pending, setPending] = useState(false)
  const sending = useRef(false)
  async function send(text) {
    if (!text.trim() || sending.current) return
    sending.current = true
    setPending(true)
    setMessages((previous) => [...previous, { role: 'user', text: text.trim() }])
    setInput('')
    try {
      const response = await onAsk(text.trim())
      // onAsk returns { answer, mode, provider }; plain strings are still accepted.
      const reply = typeof response === 'string' ? { answer: response } : response
      setMessages((previous) => [
        ...previous,
        {
          role: 'assistant',
          text: reply.answer,
          mode: reply.mode,
          provider: reply.provider,
          model: reply.model,
        },
      ])
    } catch (error) {
      setMessages((previous) => [
        ...previous,
        {
          role: 'assistant',
          text: error.message || 'تعذر الحصول على الرد الآن. يرجى المحاولة بعد قليل.',
        },
      ])
    } finally {
      sending.current = false
      setPending(false)
      field.current?.focus()
    }
  }
  return { messages, input, setInput, pending, send }
}
