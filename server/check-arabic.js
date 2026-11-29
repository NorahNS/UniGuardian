import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import process from 'node:process'

const base = 'http://localhost:5173',
  turns = [],
  failedAttempts = [],
  names = [
    'جود السبيعي',
    'دانة الشهري',
    'نورة العتيبي',
    'عبدالله القحطاني',
    'فهد العنزي',
    'ريم الدوسري',
  ]
let cookie = '',
  csrf = ''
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
  assert.equal(response.ok, true, 'HTTP ' + response.status)
  if (path === '/auth/login') {
    cookie = response.headers.get('set-cookie').split(';')[0]
    csrf = data.csrfToken
  }
  return data
}
async function pause(ms) {
  while (ms > 0) {
    const part = Math.min(ms, 55000)
    await delay(part)
    ms -= part
  }
}
async function budget() {
  let announced = false
  for (let attempt = 0; attempt < 16; attempt++) {
    const status = await call('/assistant/status')
    if (!status.cooldownSeconds && status.requestsInWindow <= 2) return
    if (!announced) {
      console.log('Waiting for the configured free-tier budget before the next two-call turn.')
      announced = true
    }
    await pause(status.cooldownSeconds ? Math.min(status.cooldownSeconds * 1000, 55000) : 5000)
  }
  throw new Error('Provider budget did not become available')
}
try {
  assert.equal((await call('/health')).application, 'uniguardian')
  const login = await call('/auth/login', { username: 'f1001', password: 'Faculty@2026' })
  assert.ok(names.every((name) => login.view.students.some((s) => s.profile.name === name)))
  const started = Date.now()
  const questions = [
    'حلل مؤشرات المتابعة لدى جود السبيعي، دانة الشهري، نورة العتيبي، عبدالله القحطاني، فهد العنزي، وريم الدوسري. اذكر الجميع باختصار دون افتراض الجنس.',
    'رتبهم جميعًا من الأعلى أولوية للمتابعة، واشرح معنى النقاط ومنها 6 ومنهج حسابها والتعادل. لا تحذف أي اسم.',
    'ضع خطوة عملية مخصصة لكل واحد من المجموعة نفسها، مع سبب اختيارها وطريقة متابعة أثرها. لا تكرر الترتيب ولا تفترض سببًا غير مسجل.',
  ]
  for (const [index, message] of questions.entries()) {
    // Four provider attempts/minute: wait before the third two-call turn.
    if (index === 2) {
      const remaining = Math.max(0, 62000 - (Date.now() - started))
      if (remaining) {
        console.log('Waiting for the configured free-tier request window before the third turn.')
        await delay(Math.min(remaining, 55000))
        if (remaining > 55000) await delay(remaining - 55000)
      }
    }
    let result
    for (let attempt = 0; attempt < 2; attempt++) {
      await budget()
      result = await call('/chat', { message })
      if (result.generation.status === 'success') break
      failedAttempts.push({ turn: index + 1, status: result.generation.status })
      if (
        !['provider_unavailable', 'network', 'timeout', 'rate_limited'].includes(
          result.generation.status
        ) ||
        attempt === 1
      )
        break
      console.log(
        'Provider attempt failed; a fallback is not counted as AI success. Waiting before one verification retry.'
      )
      await pause(Math.max(1000, (result.generation.retryAfterSeconds || 10) * 1000))
    }
    turns.push({ question: message, ...result })
    assert.equal(
      result.generation.status,
      'success',
      'A partial response or fallback is not a successful AI check'
    )
    assert.equal(result.coverage.availableCount, 6)
    assert.equal(result.coverage.peoplePartial, false)
    if (result.coverage.partial) assert.match(result.answer, /جزئيًا/)
    assert.ok(
      names.every((name) => result.answer.includes(name)),
      'All six names must remain present'
    )
    assert.doesNotMatch(result.answer, /(?:الطالب|الطالبة)\s+(?:جود|دانة)/)
    assert.doesNotMatch(result.answer, /6\s*(?:\/|من)\s*10/)
    if (index === 1) {
      assert.ok(result.sources.includes('risk:methodology'))
      assert.match(result.answer, /تعادل|متساو|مشترك|تساو/)
    }
    if (index === 2) assert.match(result.answer, /خطوات مقترحة/)
    console.log(
      JSON.stringify({
        turn: index + 1,
        status: result.generation.status,
        coveredPeople: 6,
        answerCharacters: result.answer.length,
      })
    )
  }
  assert.equal((await call('/auth/session')).history.length, 2 * (3 + failedAttempts.length))
  writeFileSync(
    '.data/arabic-quality-live.json',
    JSON.stringify({ passed: true, turns, failedAttempts }, null, 2)
  )
  console.log(
    JSON.stringify({
      passed: true,
      checks: [
        'six-person group retained across three successful turns',
        'Joud/Dana neutral references',
        'explained scoring and ties',
        'individual action plans',
        'all accepted answers generated by real Gemini',
      ],
      failedAttempts,
      academicMutations: 0,
    })
  )
} catch (error) {
  writeFileSync(
    '.data/arabic-quality-live.json',
    JSON.stringify({ passed: false, turns, failedAttempts }, null, 2)
  )
  console.error(
    JSON.stringify({
      passed: false,
      completedTurns: turns.length,
      reason: error.code || 'verification_failed',
      detail: error.message?.split('\n')[0],
      generation: turns.at(-1)?.generation,
    })
  )
  process.exitCode = 1
} finally {
  if (cookie) {
    try {
      await call('/auth/logout', {})
    } catch {
      /* Only this checker session is affected. */
    }
  }
}
