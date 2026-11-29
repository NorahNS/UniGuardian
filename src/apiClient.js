class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}
let account = null,
  currentView = null,
  csrfToken = '',
  history = [],
  revision = 0,
  serverRevision = -1
let restoration = null
const listeners = new Set()
const emit = () => {
  revision++
  listeners.forEach((fn) => fn())
}
const clear = () => {
  account = null
  currentView = null
  csrfToken = ''
  history = []
  serverRevision = -1
  emit()
}

async function request(path, options = {}) {
  let response
  try {
    response = await fetch('/api' + path, {
      method: options.method || 'GET',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(path === '/chat' ? 150000 : 35000),
    })
  } catch {
    throw new ApiError('تعذر الاتصال بالخدمة الآن. يرجى التحقق من الاتصال والمحاولة بعد قليل.', 0)
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new ApiError('تعذر إكمال الطلب الآن. يرجى المحاولة بعد قليل.', response.status)
  }
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login') clear()
    throw new ApiError(payload.error || 'تعذر إكمال الطلب الآن.', response.status)
  }
  return payload
}
function updateView(payload) {
  if (payload.view && payload.revision >= serverRevision) {
    currentView = payload.view
    serverRevision = payload.revision
  }
  emit()
}
export const remoteAcademicService = {
  subscribe(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
  getVersion: () => revision,
  getSession: () => account,
  getHistory: () => history,
  view: () => currentView,
  async login(username, password) {
    const result = await request('/auth/login', { method: 'POST', body: { username, password } })
    account = result.session
    csrfToken = result.csrfToken
    history = result.history
    serverRevision = -1
    updateView(result)
    return account
  },
  restore() {
    if (!restoration)
      restoration = (async () => {
        try {
          const result = await request('/auth/session')
          account = result.session
          csrfToken = result.csrfToken
          history = result.history
          serverRevision = -1
          updateView(result)
        } catch (error) {
          if (error.status !== 401) throw error
        }
      })().finally(() => {
        restoration = null
      })
    return restoration
  },
  async logout() {
    await request('/auth/logout', { method: 'POST', body: {} })
    clear()
  },
  async ask(_session, message) {
    void _session
    const identity = account
    const result = await request('/chat', { method: 'POST', body: { message } })
    if (account !== identity) throw new ApiError('انتهت الجلسة. يرجى تسجيل الدخول مجددًا.', 401)
    history = result.history
    emit()
    return {
      answer: result.answer,
      mode: result.mode,
      provider: result.provider,
      model: result.model,
    }
  },
}
for (const action of [
  'grade',
  'gradeSubmission',
  'updateAttendance',
  'decideRequest',
  'updateStatus',
  'updateAppointment',
  'scheduleAppointment',
  'markNotification',
]) {
  remoteAcademicService[action] = async (_session, ...args) => {
    void _session
    const identity = account
    const result = await request('/portal/actions', { method: 'POST', body: { action, args } })
    if (account === identity) updateView(result)
  }
}
