import { setTimeout as delay } from 'node:timers/promises'
import { createGemini, geminiError } from './gemini.js'
import { toJsonSchema } from './openrouter.js'
import { PortalError, messages } from './errors.js'

// Groq Cloud through its OpenAI-compatible Chat Completions API. This is only a transport
// adapter: prompts, schemas, authorization, scoped SQL and response validation stay in the
// shared pipeline. The key is read from the server environment and sent only to Groq.
export const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1'
export const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-120b'

const tooLarge = () =>
  new PortalError(503, messages.unavailable, { category: 'request_too_large', providerStatus: 413 })

export function createGroq({
  apiKey,
  model = GROQ_DEFAULT_MODEL,
  fetchImpl = fetch,
  clock = Date.now,
  sleep = delay,
  // The outer timeouts cover queueing and the rate-limit wait; the HTTP request itself is
  // bounded separately by fetchTimeoutMs.
  timeoutMs = 75000,
  generateTimeoutMs = 80000,
  fetchTimeoutMs = 25000,
  // Free plan: 8,000 tokens per minute per model. Groq refills this as a token bucket
  // (about 133 tokens per second) and counts actual prompt + completion tokens.
  tokensPerMinute = 7600,
  maxWaitMs = 60000,
  // Largest rate-limit wait honoured when Groq itself answers 429 (one retry only).
  maxRetryAfterMs = 40000,
  reasoningEffort = 'low',
  ...options
} = {}) {
  let charsPerToken = 3,
    remaining = null
  let level = tokensPerMinute,
    stamp = clock()
  const refill = () => {
    const now = clock()
    level = Math.min(tokensPerMinute, level + ((now - stamp) * tokensPerMinute) / 60000)
    stamp = now
  }
  // Wait (bounded) until the bucket holds the estimated cost instead of failing the user.
  async function reserve(need, signal) {
    for (;;) {
      refill()
      if (level >= need) {
        level -= need
        return
      }
      const wait = Math.ceil(((need - level) * 60000) / tokensPerMinute)
      if (wait > maxWaitMs || signal?.aborted)
        throw new PortalError(429, messages.rate, {
          category: 'rate_limited',
          retryAfter: Math.max(1, Math.ceil(wait / 1000)),
          providerStatus: 429,
        })
      await sleep(wait + 100)
    }
  }
  async function send(body, signal) {
    let response
    try {
      response = await fetchImpl(GROQ_ENDPOINT + '/chat/completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.any([signal, AbortSignal.timeout(fetchTimeoutMs)]),
      })
    } catch (error) {
      throw geminiError(error)
    }
    let data
    try {
      data = await response.json()
    } catch {
      throw new PortalError(502, messages.empty, { category: 'invalid_response' })
    }
    return { response, data }
  }
  const client = {
    models: {
      generateContent: async ({ contents, config }) => {
        if (!apiKey)
          throw new PortalError(503, messages.unavailable, { category: 'missing_configuration' })
        const schema = toJsonSchema(config.responseSchema)
        const system =
          config.systemInstruction +
          '\nReturn only valid JSON conforming to this schema:\n' +
          JSON.stringify(schema)
        const messagesList = [
          { role: 'system', content: system },
          ...contents.map((item) => ({
            role: item.role === 'model' ? 'assistant' : item.role,
            content: item.parts.map((p) => p.text || '').join('\n'),
          })),
        ]
        const chars = messagesList.reduce((n, m) => n + m.content.length, 0)
        const promptTokens = Math.ceil(chars / charsPerToken)
        // Reasoning tokens share the output budget, so keep a floor for the visible JSON.
        const wanted = Math.max(config.maxOutputTokens || 1000, 1200)
        if (promptTokens + 900 > tokensPerMinute) throw tooLarge()
        const maxTokens = Math.min(wanted, tokensPerMinute - promptTokens)
        const body = JSON.stringify({
          model,
          messages: messagesList,
          // Strict copying of cited figures matters more than variety.
          temperature: Math.min(config.temperature ?? 0, 0.1),
          max_completion_tokens: maxTokens,
          reasoning_effort: reasoningEffort,
          stream: false,
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'academic_response', strict: false, schema },
          },
        })
        // Admission is estimated as prompt plus a typical answer; the real usage replaces it.
        const need = promptTokens + Math.min(maxTokens, 1000)
        let result
        for (let attempt = 0; attempt < 2; attempt++) {
          await reserve(need, config.abortSignal)
          let sent
          try {
            sent = await send(body, config.abortSignal)
          } catch (error) {
            level = Math.min(tokensPerMinute, level + need)
            throw error
          }
          const { response, data } = sent
          const header = Number(response.headers?.get?.('x-ratelimit-remaining-tokens'))
          if (Number.isFinite(header) && response.headers?.get?.('x-ratelimit-remaining-tokens')) {
            remaining = header
            refill()
            level = Math.min(tokensPerMinute, Math.max(0, header - (8000 - tokensPerMinute)))
          }
          if (response.ok && !data.error) {
            result = data
            break
          }
          const status = response.ok ? Number(data.error?.code) || 502 : response.status
          if (status === 413) throw tooLarge()
          // 400 "Failed to generate JSON": the model produced unusable output for this prompt.
          // That is a per-answer failure, not a configuration error, so it must not put the whole
          // provider on a cooldown; the failover chain simply tries another model.
          if (status === 400 && data?.error?.code === 'json_validate_failed')
            throw new PortalError(502, messages.empty, { category: 'invalid_response' })
          if (status === 429) {
            const seconds = Number(response.headers?.get?.('retry-after'))
            const retryAfter = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 20
            // Our estimate was low: honour Groq's own wait once, if it is short.
            if (
              attempt === 0 &&
              retryAfter * 1000 <= maxRetryAfterMs &&
              !config.abortSignal?.aborted
            ) {
              level = 0
              stamp = clock()
              await sleep(retryAfter * 1000 + 200)
              continue
            }
            throw new PortalError(429, messages.rate, {
              category: 'rate_limited',
              providerStatus: 429,
              retryAfter: Math.min(3600, retryAfter),
            })
          }
          // Never propagate the upstream message: it can echo organisation identifiers.
          throw geminiError({ status })
        }
        const total = Number(result.usage?.prompt_tokens)
        if (total > 0) charsPerToken = Math.min(4.5, Math.max(1.5, chars / total))
        const choice = result.choices?.[0]
        if (
          choice?.finish_reason !== 'stop' ||
          typeof choice.message?.content !== 'string' ||
          !choice.message.content.trim()
        )
          throw new PortalError(502, messages.empty, { category: 'invalid_response' })
        return { text: choice.message.content, usage: result.usage }
      },
    },
  }
  const engine = createGemini({
    apiKey,
    model,
    client,
    clock,
    sleep,
    timeoutMs,
    generateTimeoutMs,
    maxCallsPerMinute: 25,
    ...options,
  })
  return {
    ...engine,
    provider: 'groq',
    model,
    diagnostics: () => {
      refill()
      return {
        ...engine.diagnostics(),
        provider: 'groq',
        configured: !!apiKey,
        model,
        tokenBucketLevel: Math.round(level),
        tokensPerMinuteLimit: tokensPerMinute,
        remainingTokensHeader: remaining,
      }
    },
  }
}
