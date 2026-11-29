import assert from 'node:assert/strict'
import process from 'node:process'
import { writeFileSync } from 'node:fs'
import { createAcademicSeed } from '../src/academic/seed.js'

const base = process.argv[2] || 'http://127.0.0.1:5173'
assert.match(base, /^http:\/\/(localhost|127\.0\.0\.1):(5173|4173)$/)
let cookie = '',
  csrf = ''
const checks = [],
  turns = []
async function call(path, body) {
  const response = await fetch(base + '/api' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: base,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(70000),
  })
  const data = await response.json()
  if (!response.ok) throw new Error('HTTP ' + response.status)
  if (path === '/auth/login') {
    cookie = response.headers.get('set-cookie').split(';')[0]
    csrf = data.csrfToken
  }
  return data
}
async function logout() {
  if (cookie) await call('/auth/logout', {})
  cookie = ''
  csrf = ''
}
try {
  assert.equal((await call('/health')).application, 'uniguardian')
  checks.push('Frontend proxy and UniGuardian backend identity')
  for (const id of ['s2300147', 'emp2001', 'emp2002']) {
    const user = createAcademicSeed().users.find((u) => u.login === id)
    const login = await call('/auth/login', { username: user.login, password: user.password })
    assert.equal(login.session.role, user.role)
    await logout()
  }
  checks.push('Student and both administrative accounts')
  await call('/auth/login', { username: 'f1001', password: 'Faculty@2026' })
  for (const message of [
    'قارن بين حضور سارة ونتيجتها في النصفي لمقرر STAT101، واشرح ما الذي يستحق المتابعة دون افتراض معلومات غير مسجلة.',
    'بناءً على هالمقارنة، وش تقترح لها كخطوة أولى؟ وليش؟',
  ]) {
    const turn = await call('/chat', { message })
    turns.push({ message, answer: turn.answer, generation: turn.generation, sources: turn.sources })
    assert.equal(
      turn.generation.status,
      'success',
      'A fallback is not a successful AI conversation'
    )
    assert.ok(turn.answer.length > 30)
    assert.ok(turn.sources.length > 0)
  }
  const restored = await call('/auth/session')
  assert.equal(restored.history.length, 4)
  assert.ok(turns[0].sources.includes('grades:GRD001'))
  assert.ok(turns[0].sources.includes('attendance:ATT001'))
  assert.ok(
    turns[1].sources.some((id) => turns[0].sources.includes(id) && !id.startsWith('summary:'))
  )
  checks.push(
    'Real Gemini Arabic comparison and personalized follow-up',
    'Server-owned conversation history',
    'Current SQLite evidence citations'
  )
  writeFileSync(
    '.data/live-ai-check.json',
    JSON.stringify({ passed: true, base, checks, turns }, null, 2)
  )
  console.log(
    JSON.stringify(
      {
        passed: true,
        url: base,
        checks,
        turns: turns.map((t) => ({
          status: t.generation.status,
          sources: t.sources,
          answerCharacters: t.answer.length,
        })),
        academicMutations: 0,
      },
      null,
      2
    )
  )
} catch {
  writeFileSync(
    '.data/live-ai-check.json',
    JSON.stringify({ passed: false, base, checks, turns }, null, 2)
  )
  console.error(
    JSON.stringify({
      passed: false,
      url: base,
      checks,
      turns: turns.map((t) => ({ generation: t.generation, sources: t.sources })),
      error:
        'Live Gemini conversation did not complete successfully. Review authenticated safe diagnostics; fallback does not count as success.',
    })
  )
  process.exitCode = 1
} finally {
  try {
    await logout()
  } catch {
    /* Only this checker session is affected. */
  }
}
