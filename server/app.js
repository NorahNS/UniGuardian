import express from 'express'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { messages, PortalError } from './errors.js'
import { answerAcademicQuestion } from './assistant.js'

export const SESSION_COOKIE = 'uniguardian_session'
const token = () => randomBytes(32).toString('hex')
const publicHistory = (entry) =>
  entry.history.map(({ role, text, mode, provider, model }) => ({
    role,
    text,
    ...(mode ? { mode, provider, ...(model ? { model } : {}) } : {}),
  }))
const strict = (body, keys) =>
  body &&
  typeof body === 'object' &&
  !Array.isArray(body) &&
  Object.keys(body).every((key) => keys.includes(key))
const check = (condition, status = 400, message = messages.invalid) => {
  if (!condition) throw new PortalError(status, message)
}
const cookieToken = (request) => {
  const cookie = request.headers.cookie || ''
  return cookie
    .split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(SESSION_COOKIE + '='))
    ?.slice(SESSION_COOKIE.length + 1)
}
const equal = (a, b) =>
  typeof a === 'string' &&
  typeof b === 'string' &&
  a.length === b.length &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b))

export function createPortalApp({
  service,
  gemini,
  clock = Date.now,
  sessionTtlMs = 2 * 60 * 60 * 1000,
  chatLimit = 12,
} = {}) {
  const app = express()
  const sessions = new Map(),
    loginAttempts = new Map()
  app.disable('x-powered-by')
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    res.set('X-Content-Type-Options', 'nosniff')
    next()
  })
  app.use('/api', (req, _res, next) => {
    const origin = req.get('origin')
    if (origin && !/^http:\/\/(localhost|127\.0\.0\.1):(5173|4173|4179|43171|43172|43173)$/.test(origin))
      return next(new PortalError(403, messages.permission))
    if (req.method !== 'GET' && !req.is('application/json'))
      return next(new PortalError(415, messages.invalid))
    next()
  })
  app.use('/api', express.json({ limit: '8kb' }))
  function revoke(key) {
    const entry = sessions.get(key)
    if (entry) {
      service.logout(entry.session)
      sessions.delete(key)
    }
  }
  function clean() {
    for (const [key, entry] of sessions) if (entry.expires <= clock()) revoke(key)
    for (const [key, entry] of loginAttempts) if (entry.until <= clock()) loginAttempts.delete(key)
  }
  function authenticated(req, _res, next) {
    clean()
    const entry = sessions.get(cookieToken(req))
    if (!entry) return next(new PortalError(401, messages.auth))
    if (req.method !== 'GET' && !equal(req.get('x-csrf-token'), entry.csrfToken))
      return next(new PortalError(403, messages.permission))
    req.portalSession = entry
    next()
  }
  function payload(entry) {
    return {
      session: entry.session,
      csrfToken: entry.csrfToken,
      view: service.view(entry.session),
      revision: service.getVersion(),
      history: publicHistory(entry),
    }
  }
  app.get('/api/health', (_req, res) => res.json({ ok: true, application: 'uniguardian' }))
  app.post('/api/auth/login', (req, res) => {
    clean()
    check(
      strict(req.body, ['username', 'password']) &&
        typeof req.body.username === 'string' &&
        typeof req.body.password === 'string' &&
        req.body.username.length <= 80 &&
        req.body.password.length <= 200
    )
    const key = req.ip
    const attempts = loginAttempts.get(key) || { count: 0, until: clock() + 60000 }
    loginAttempts.set(key, attempts)
    check(
      attempts.count < 10,
      429,
      'تكررت محاولات الدخول. يرجى الانتظار قليلًا ثم المحاولة مجددًا.'
    )
    let session
    try {
      session = service.login(req.body.username, req.body.password)
    } catch {
      attempts.count++
      throw new PortalError(401, 'بيانات الدخول غير صحيحة.')
    }
    revoke(cookieToken(req))
    check(sessions.size < 1000, 503, messages.unavailable)
    loginAttempts.delete(key)
    const entry = {
      session,
      csrfToken: token(),
      expires: clock() + sessionTtlMs,
      history: [],
      aiHistory: [],
      selection: null,
      busy: false,
      requests: [],
      plans: new Map(),
    }
    const sessionId = token()
    sessions.set(sessionId, entry)
    res.cookie(SESSION_COOKIE, sessionId, {
      httpOnly: true,
      sameSite: 'strict',
      secure: false,
      path: '/api',
      maxAge: sessionTtlMs,
    })
    res.json(payload(entry))
  })
  app.get('/api/auth/session', authenticated, (req, res) => res.json(payload(req.portalSession)))
  app.post('/api/auth/logout', authenticated, (req, res) => {
    check(strict(req.body, []))
    revoke(cookieToken(req))
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'strict', path: '/api' })
    res.json({ ok: true })
  })
  app.get('/api/portal/view', authenticated, (req, res) =>
    res.json({ view: service.view(req.portalSession.session), revision: service.getVersion() })
  )
  const actions = {
    grade: 2,
    gradeSubmission: 2,
    updateAttendance: 2,
    decideRequest: 3,
    updateStatus: 2,
    updateAppointment: 2,
    scheduleAppointment: 4,
    markNotification: 1,
  }
  app.post('/api/portal/actions', authenticated, (req, res) => {
    check(strict(req.body, ['action', 'args']))
    const { action, args } = req.body
    check(Object.hasOwn(actions, action) && Array.isArray(args) && args.length === actions[action])
    try {
      service[action](req.portalSession.session, ...args)
    } catch (error) {
      if (error.message === messages.permission || /صلاحية/.test(error.message))
        throw new PortalError(403, messages.permission)
      throw new PortalError(
        400,
        /[\u0600-\u06ff]/.test(error.message) ? error.message.slice(0, 300) : messages.invalid
      )
    }
    res.json({ view: service.view(req.portalSession.session), revision: service.getVersion() })
  })
  app.get('/api/assistant/status', authenticated, (_req, res) =>
    res.json(gemini.diagnostics?.() || { configured: false })
  )
  app.post('/api/chat', authenticated, async (req, res) => {
    check(
      strict(req.body, ['message']) &&
        typeof req.body.message === 'string' &&
        req.body.message.trim().length > 0 &&
        req.body.message.length <= 1000
    )
    const entry = req.portalSession
    entry.requests = entry.requests.filter((time) => time > clock() - 60000)
    check(entry.requests.length < chatLimit, 429, messages.rate)
    check(!entry.busy, 409, 'يرجى انتظار اكتمال الرد الحالي.')
    entry.requests.push(clock())
    entry.busy = true
    try {
      const question = req.body.message.trim()
      const result = await answerAcademicQuestion({
        service,
        session: entry.session,
        gemini,
        question,
        history: entry.aiHistory,
        previous: entry.selection,
        cache: entry.plans,
        clock,
      })
      const { answer, generation, sources } = result
      check(sessions.get(cookieToken(req)) === entry && entry.expires > clock(), 401, messages.auth)
      // mode tells the UI whether this text is validated model output or a non-AI fallback/notice.
      const mode =
        generation?.status === 'cached'
          ? 'cached'
          : generation?.status === 'success'
            ? 'ai'
            : 'fallback'
      const provider = generation?.provider || gemini?.provider || 'gemini'
      entry.history.push(
        { role: 'user', text: question },
        { role: 'assistant', text: answer, mode, provider, model: generation?.model }
      )
      entry.history = entry.history.slice(-24)
      if (result.memoryQuestion)
        entry.aiHistory = [...entry.aiHistory, { role: 'user', text: result.memoryQuestion }].slice(
          -3
        )
      entry.selection = result.selection
      res.json({
        answer,
        mode,
        provider,
        ...(generation?.model ? { model: generation.model } : {}),
        history: publicHistory(entry),
        generation,
        sources,
        ...(result.coverage ? { coverage: result.coverage } : {}),
      })
    } catch (error) {
      check(sessions.get(cookieToken(req)) === entry && entry.expires > clock(), 401, messages.auth)
      throw error
    } finally {
      entry.busy = false
    }
  })
  app.use('/api', (_req, _res, next) => next(new PortalError(404, messages.invalid)))
  app.use((error, _req, res, _next) => {
    void _next
    if (error instanceof PortalError) {
      if (error.status === 429) res.set('Retry-After', String(error.retryAfter || 60))
      return res.status(error.status).json({ error: error.message })
    }
    if (error.type === 'entity.too.large') return res.status(413).json({ error: messages.invalid })
    if (error.type === 'entity.parse.failed')
      return res.status(400).json({ error: messages.invalid })
    // Do not serialize exceptions: provider errors can contain request URLs and credentials.
    return res.status(503).json({ error: messages.network })
  })
  return app
}
