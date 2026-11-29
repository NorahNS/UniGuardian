// Shows whether an assistant message is validated model output or a non-AI fallback/notice.
const providers = { gemini: 'Gemini', openrouter: 'OpenRouter', groq: 'Groq' }

export default function ChatBadge({ message }) {
  if (message.role !== 'assistant' || !message.mode) return null
  const name = providers[message.provider] || 'الذكاء الاصطناعي'
  // The exact model is shown so a viewer can verify which model wrote the answer.
  const model = message.model ? ' · ' + message.model.split('/').pop() : ''
  if (message.mode === 'fallback')
    return (
      <span className="chat-badge fallback" data-mode="fallback">
        ⚠ رد احتياطي — لم يُولَّد بالذكاء الاصطناعي
      </span>
    )
  return (
    <span className="chat-badge ai" data-mode={message.mode}>
      ✦{' '}
      {message.mode === 'cached'
        ? `رد ${name}${model} محفوظ مؤقتًا بعد التحقق`
        : `رد مولَّد بواسطة ${name}${model}`}
    </span>
  )
}
