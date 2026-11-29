import { createGemini, geminiError } from './gemini.js'
import { PortalError, messages } from './errors.js'

const endpoint = 'https://openrouter.ai/api/v1'
const freeModel = (id) => typeof id === 'string' && /^[a-z0-9._-]+\/[a-z0-9._-]+:free$/.test(id)
const zeroPrice = (value) =>
  ['string', 'number'].includes(typeof value) && String(value).trim() !== '' && Number(value) === 0
const unavailable = () =>
  new PortalError(503, 'لا يتوفر نموذج مجاني مناسب للمساعد حاليًا. يرجى المحاولة لاحقًا.', {
    category: 'model_unavailable',
  })

// Transport adapter: reuse the existing planning prompts, schemas and limits.
// Authorized SQLite retrieval and answer validation stay in the shared pipeline.
export function createOpenRouter({
  apiKey,
  model = '',
  fetchImpl = fetch,
  clock = Date.now,
  timeoutMs = 25000,
  ...options
} = {}) {
  if (model && !freeModel(model))
    throw new Error(
      'OPENROUTER_MODEL must be an exact provider/model:free identifier; paid models are disabled.'
    )
  let selected = null,
    catalogUntil = 0
  async function jsonRequest(path, init) {
    let response
    try {
      response = await fetchImpl(endpoint + path, init)
    } catch (error) {
      throw geminiError(error)
    }
    let data
    try {
      data = await response.json()
    } catch {
      throw new PortalError(502, messages.empty, { category: 'invalid_response' })
    }
    if (!response.ok || data.error) {
      const status = response.ok ? Number(data.error?.code) || 502 : response.status
      if (status === 402)
        throw new PortalError(503, messages.unavailable, {
          category: 'account_restricted',
          providerStatus: 402,
        })
      if (status === 429) {
        const header = response.headers.get('retry-after'),
          seconds = Number(header)
        const retryAfter =
          header && Number.isFinite(seconds)
            ? seconds
            : Math.ceil((Date.parse(header) - clock()) / 1000)
        throw new PortalError(429, messages.rate, {
          category: 'rate_limited',
          providerStatus: 429,
          retryAfter: Number.isFinite(retryAfter) ? Math.min(3600, Math.max(1, retryAfter)) : 60,
        })
      }
      // Do not propagate raw upstream messages, metadata, prompts or credentials.
      throw geminiError({ status })
    }
    return data
  }
  const client = {
    models: {
      generateContent: async ({ contents, config }) => {
        if (!apiKey)
          throw new PortalError(503, messages.unavailable, { category: 'missing_configuration' })
        if (!selected || clock() >= catalogUntil) {
          const catalog = await jsonRequest('/models', { signal: config.abortSignal })
          selected =
            (catalog.data || []).find(
              (entry) =>
                freeModel(entry.id) &&
                (model ? entry.id === model : entry.id.startsWith('qwen/')) &&
                zeroPrice(entry.pricing?.prompt) &&
                zeroPrice(entry.pricing?.completion) &&
                zeroPrice(entry.pricing?.request ?? 0) &&
                entry.supported_parameters?.includes('response_format')
            ) || null
          if (!selected) throw unavailable()
          catalogUntil = clock() + 300000
        }
        const schema = toJsonSchema(config.responseSchema)
        const structured = selected.supported_parameters.includes('structured_outputs')
        const body = {
          model: selected.id,
          stream: false,
          messages: [
            {
              role: 'system',
              content:
                config.systemInstruction +
                '\nReturn only valid JSON conforming to this schema:\n' +
                JSON.stringify(schema),
            },
            ...contents.map((item) => ({
              role: item.role === 'model' ? 'assistant' : item.role,
              content: item.parts.map((p) => p.text || '').join('\n'),
            })),
          ],
          temperature: config.temperature,
          max_tokens: config.maxOutputTokens,
          provider: {
            allow_fallbacks: false,
            require_parameters: true,
            max_price: { prompt: 0, completion: 0 },
          },
          response_format: structured
            ? {
                type: 'json_schema',
                json_schema: { name: 'academic_response', strict: false, schema },
              }
            : { type: 'json_object' },
          ...(selected.supported_parameters.includes('reasoning')
            ? { reasoning: { enabled: false } }
            : {}),
        }
        const data = await jsonRequest('/chat/completions', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: config.abortSignal,
        })
        const choice = data.choices?.[0]
        if (
          choice?.finish_reason !== 'stop' ||
          typeof choice.message?.content !== 'string' ||
          !choice.message.content.trim()
        )
          throw new PortalError(502, messages.empty, { category: 'invalid_response' })
        return { text: choice.message.content }
      },
    },
  }
  const engine = createGemini({
    apiKey,
    model: model || 'free-qwen',
    client,
    clock,
    timeoutMs,
    ...options,
  })
  return {
    ...engine,
    provider: 'openrouter',
    diagnostics: () => ({
      ...engine.diagnostics(),
      provider: 'openrouter',
      configured: !!apiKey,
      model: selected?.id || model || null,
    }),
  }
}

export function toJsonSchema(value) {
  if (Array.isArray(value)) return value.map(toJsonSchema)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      key === 'type' && typeof item === 'string' ? item.toLowerCase() : toJsonSchema(item),
    ])
  )
}
