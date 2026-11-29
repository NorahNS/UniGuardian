import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createPortalApp } from '../server/app.js'
import { createAcademicService } from '../src/academic/service.js'
import { openAcademicDatabase } from '../server/database.js'
import { fixtureGemini } from '../tests/helpers/assistant.js'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, writeFile, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean)
let executable
for (const candidate of candidates) {
  try {
    await access(candidate)
    executable = candidate
    break
  } catch {
    /* try next installed browser */
  }
}
assert.ok(executable, 'Set CHROME_PATH to a Chromium browser executable.')
const appointmentDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
const profile = await mkdtemp(join(tmpdir(), 'uniguardian-browser-'))
const repository = openAcademicDatabase({ path: join(profile, 'academic.sqlite') })
// Isolated backend fixture: exercises real HTTP auth and retrieval without consuming Gemini quota.
const app = createPortalApp({
  service: createAcademicService({ repository }),
  gemini: fixtureGemini(),
})
const backend = app.listen(0, '127.0.0.1')
await once(backend, 'listening')
const vite = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '43172', '--strictPort'],
  {
    windowsHide: true,
    stdio: 'pipe',
    env: { ...process.env, API_PROXY_TARGET: 'http://127.0.0.1:' + backend.address().port },
  }
)
const browser = spawn(
  executable,
  [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profile,
    'about:blank',
  ],
  { windowsHide: true, stdio: 'ignore' }
)
let socket,
  sequence = 0
const pending = new Map(),
  errors = []
async function until(fn, message) {
  for (let i = 0; i < 120; i++) {
    const result = await fn()
    if (result) return result
    await delay(100)
  }
  throw new Error(message)
}
function command(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}
async function evaluate(expression) {
  const response = await command('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })
  if (response.exceptionDetails)
    throw new Error(
      response.exceptionDetails.text + ' ' + response.exceptionDetails.exception?.description
    )
  return response.result?.value
}
async function act(code) {
  await evaluate('(()=>{' + code + '})()')
  await delay(70)
}
const setInput = (selector, value) =>
  `const input=document.querySelector(${JSON.stringify(selector)});if(!input)throw new Error('Missing input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));`
const selectValue = (selector, value) =>
  `const input=document.querySelector(${JSON.stringify(selector)});input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('change',{bubbles:true}));`
async function clickText(text) {
  await act(
    `const b=[...document.querySelectorAll('button')].find(b=>(b.textContent.trim()===${JSON.stringify(text)} || b.childNodes[0]?.textContent.trim()===${JSON.stringify(text)}));if(!b)throw new Error('Missing button '+${JSON.stringify(text)});b.click();`
  )
}
async function login(id, password) {
  await until(
    () =>
      evaluate(
        "!!document.querySelector('.login-card button[type=submit]') && !document.querySelector('.login-card button[type=submit]').disabled"
      ),
    'Login did not become ready'
  )
  await act(setInput('#username', id))
  await act(setInput('#password', password))
  await act("document.querySelector('.login-card form').requestSubmit()")
  await until(
    () => evaluate("!!document.querySelector('.student-dashboard')"),
    'Dashboard did not open for ' + id
  )
}
async function assertProfile(expected) {
  const actual = await evaluate(`(()=>{
    const sidebar=document.querySelector('.portal-sidebar'),card=sidebar.querySelector('.sidebar-profile'),nav=sidebar.querySelector('nav')
    return {name:card.querySelector('h2').textContent,text:card.textContent,email:card.querySelector('a').getAttribute('href'),avatar:card.querySelector('[role=img]').getBoundingClientRect().width,menuBelow:!!(card.compareDocumentPosition(nav)&Node.DOCUMENT_POSITION_FOLLOWING),branded:sidebar.textContent.includes('UniGuardian AI')}
  })()`)
  assert.equal(actual.name, expected.name)
  for (const value of expected.fields)
    assert.ok(actual.text.includes(value), 'Missing sidebar field: ' + value)
  assert.equal(actual.email, 'mailto:' + expected.email)
  assert.ok(actual.avatar > 0)
  assert.ok(actual.menuBelow)
  assert.equal(actual.branded, false)
}
async function screenshot(name) {
  const { data } = await command('Page.captureScreenshot', { format: 'png' })
  const path = join(profile, name + '.png')
  await writeFile(path, Buffer.from(data, 'base64'))
  return path
}
try {
  await until(async () => {
    try {
      const r = await fetch('http://127.0.0.1:43172')
      return r.ok
    } catch {
      return false
    }
  }, 'Vite did not start')
  const port = await until(async () => {
    try {
      return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]
    } catch {
      return false
    }
  }, 'Browser did not start')
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  socket = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = reject
  })
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.id) {
      const p = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) p?.reject(new Error(message.error.message))
      else p?.resolve(message.result)
    }
    if (message.method === 'Runtime.exceptionThrown')
      errors.push(
        message.params.exceptionDetails.exception?.description ||
          message.params.exceptionDetails.text
      )
  }
  await command('Runtime.enable')
  await command('Page.enable')
  await command('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await command('Page.navigate', { url: 'http://127.0.0.1:43172' })
  await until(() => evaluate("!!document.querySelector('#username')"), 'Login did not render')
  await until(
    () => evaluate("!document.querySelector('.login-card button[type=submit]').disabled"),
    'Session restoration did not finish'
  )
  for (const path of [
    '/.env.example',
    '/server/index.js',
    '/src/academic/seed.js',
    '/src/academic/saraBaseline.js',
  ]) {
    assert.equal(
      await evaluate(`fetch(${JSON.stringify(path)}).then(response=>response.status)`),
      403,
      'Protected source file was accessible'
    )
  }
  await act(setInput('#username', 'f1001'))
  await act(setInput('#password', 'incorrect'))
  await act("document.querySelector('.login-card form').requestSubmit()")
  await until(
    () => evaluate("!!document.querySelector('.login-message')"),
    'Invalid-login message did not appear'
  )
  await login('f1001', 'Faculty@2026')
  assert.equal(
    await evaluate("document.querySelector('.portal-brand').textContent"),
    'بوابة عضو هيئة التدريس'
  )
  await assertProfile({
    name: 'Dr. Amal Hassan',
    fields: ['f1001', 'أستاذة مساعدة', 'الحوسبة والمعلوماتية', 'كلية الحوسبة والمعلوماتية'],
    email: 'f1001@faculty.uniguardian.local',
  })
  const facultyScreenshot = await screenshot('faculty')
  await act("document.querySelector('.student-ai-button').click()")
  await act(setInput('#staff-chat-input', 'الطلبات المعلقة'))
  await act("document.querySelector('.chat-form').requestSubmit()")
  await until(
    () => evaluate("document.querySelector('.chat-messages').textContent.includes('حسب السجلات')"),
    'Staff assistant did not answer'
  )
  await act('document.querySelector(\'[aria-label="إغلاق المساعد"]\').click()')

  for (const expected of [
    {
      login: 'f1002',
      password: 'Faculty@2026',
      name: 'Dr. Mona Khalid',
      fields: ['f1002', 'أستاذة مساعدة', 'المهارات المشتركة', 'كلية العلوم والدراسات النظرية'],
      email: 'f1002@faculty.uniguardian.local',
    },
    {
      login: 'f1003',
      password: 'Faculty@2026',
      name: 'Dr. Faisal Omar',
      fields: ['f1003', 'أستاذ مساعد', 'الحوسبة والمعلوماتية', 'كلية الحوسبة والمعلوماتية'],
      email: 'f1003@faculty.uniguardian.local',
    },
    {
      login: 'emp2001',
      password: 'Affairs@2026',
      name: 'أسماء الشمري',
      fields: ['emp2001', 'أخصائية شؤون الطلاب', 'عمادة شؤون الطلاب', 'الدمام'],
      email: 'emp2001@staff.uniguardian.local',
    },
    {
      login: 'emp2002',
      password: 'Affairs@2026',
      name: 'أحمد القحطاني',
      fields: ['emp2002', 'أخصائي شؤون الطلاب', 'عمادة شؤون الطلاب', 'الرياض'],
      email: 'emp2002@staff.uniguardian.local',
    },
  ]) {
    await clickText('تسجيل الخروج ↪')
    await login(expected.login, expected.password)
    await assertProfile(expected)
  }
  await clickText('تسجيل الخروج ↪')
  await login('f1001', 'Faculty@2026')
  for (const text of [
    'المقررات والجدول',
    'الدرجات والحضور',
    'تقييم الواجبات',
    'الطلبات الأكاديمية',
    'الإشعارات',
    'سجل الإجراءات',
  ])
    await clickText(text)
  await clickText('الدرجات والحضور')
  await act(setInput('input[name=score]', 29))
  await act("document.querySelector('input[name=score]').form.requestSubmit()")
  await until(
    () => evaluate("document.querySelector('.portal-notice')?.textContent.includes('تم حفظ')"),
    'Academic action did not finish'
  )
  await clickText('تسجيل الخروج ↪')
  await login('emp2001', 'Affairs@2026')
  const affairsScreenshot = await screenshot('affairs')
  await act("document.querySelector('.student-ai-button').click()")
  await act(setInput('#staff-chat-input', 'الطلبات المعلقة'))
  await act("document.querySelector('.chat-form').requestSubmit()")
  await until(
    () => evaluate("document.querySelector('.chat-messages').textContent.includes('حسب السجلات')"),
    'Staff assistant did not answer'
  )
  await act('document.querySelector(\'[aria-label="إغلاق المساعد"]\').click()')

  for (const text of [
    'سجلات الطلاب',
    'الطلبات والأعذار',
    'مواعيد الطلاب',
    'الإشعارات',
    'سجل الإجراءات',
  ])
    await clickText(text)
  await clickText('سجلات الطلاب')
  await act(selectValue('select[name=status]', 'OnLeave'))
  await act("document.querySelector('select[name=status]').form.requestSubmit()")
  await until(
    () => evaluate("document.querySelector('.portal-notice')?.textContent.includes('تم حفظ')"),
    'Academic action did not finish'
  )
  await clickText('الطلبات والأعذار')
  await act(
    "const form=document.querySelector('.request-actions');form.requestSubmit(form.querySelector('button[value=approved]'))"
  )
  await until(
    () => evaluate("document.querySelector('.portal-notice')?.textContent.includes('تم حفظ')"),
    'Academic action did not finish'
  )
  await clickText('مواعيد الطلاب')
  await act(setInput('input[name=date]', appointmentDate))
  await act(setInput('input[name=time]', '13:30'))
  await act(setInput('input[name=subject]', 'متابعة دراسية'))
  await act("document.querySelector('.appointment-form').requestSubmit()")
  await until(
    () => evaluate("document.querySelector('.portal-notice')?.textContent.includes('تم حجز')"),
    'Appointment was not saved'
  )
  await clickText('تسجيل الخروج ↪')
  await login('s2300147', 'Demo@1234')
  assert.ok(
    await evaluate(
      "document.querySelector('.student-profile').textContent.includes('إجازة دراسية')"
    )
  )
  await act("document.querySelector('.student-ai-button').click()")
  await act(setInput('#chat-input', 'grades STAT101'))
  await act("document.querySelector('.chat-form').requestSubmit()")
  await until(
    () => evaluate("document.querySelector('.chat-messages').textContent.includes('29/30')"),
    'Student assistant did not answer'
  )
  assert.ok(
    await evaluate(
      "[...document.querySelectorAll('.chat-badge.ai')].some((b) => b.textContent.includes('رد مولَّد بواسطة'))"
    ),
    'Assistant answer is not labelled as model-generated'
  )
  await clickText('حاسبة المعدل المتوقع')
  await act(
    "document.querySelectorAll('.scenario select').forEach(input=>{input.value='A';input.dispatchEvent(new Event('change',{bubbles:true}))})"
  )
  assert.ok(
    await evaluate("document.querySelector('.scenario-result').textContent.includes('3.56')")
  )
  await act('document.querySelector(\'[aria-label="إغلاق المساعد"]\').click()')
  await command('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  })
  const mobileScreenshot = await screenshot('student-mobile')
  assert.ok(
    await evaluate('document.documentElement.scrollWidth<=window.innerWidth'),
    'Student layout overflows mobile viewport'
  )
  await clickText('خروج ↪')
  await login('f1001', 'Faculty@2026')
  assert.ok(
    await evaluate('document.documentElement.scrollWidth<=window.innerWidth'),
    'Faculty layout overflows mobile viewport'
  )
  await clickText('تسجيل الخروج ↪')
  await login('s2300147', 'Demo@1234')
  await act("document.querySelector('.student-ai-button').click()")
  await act(setInput('#chat-input', 'grades STAT101'))
  await act("document.querySelector('.chat-form').requestSubmit()")
  await until(
    () => evaluate("document.querySelector('.chat-messages').textContent.includes('29/30')"),
    'Grade was not persisted'
  )
  await evaluate('window.__reloadMarker=true')
  await command('Page.reload')
  await until(
    () =>
      evaluate(
        "typeof window.__reloadMarker==='undefined' && !!document.querySelector('.student-ai-button')"
      ),
    'Server session was not restored'
  )
  await act("document.querySelector('.student-ai-button').click()")
  assert.ok(
    await evaluate("document.querySelector('.chat-messages').textContent.includes('29/30')"),
    'Conversation was not restored'
  )
  // Student service pages: internal simulations that read the same database as every dashboard.
  await act('document.querySelector(\'[aria-label="إغلاق المساعد"]\').click()')
  const serviceShots = []
  for (const [size, width, height, mobile] of [
    ['desktop', 1280, 900, false],
    ['mobile', 390, 844, true],
  ]) {
    await command('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    })
    const openService = async (card, heading, shot) => {
      await act(
        `[...document.querySelectorAll('.system-card')].find((b) => b.textContent.includes(${JSON.stringify(card)})).click()`
      )
      await until(
        () =>
          evaluate(
            `!!document.querySelector('.sp-page h2')?.textContent.includes(${JSON.stringify(heading)})`
          ),
        `Service page did not open: ${card}`
      )
      assert.ok(
        await evaluate('document.documentElement.scrollWidth<=window.innerWidth'),
        `Service page overflows ${size} viewport: ${card}`
      )
      serviceShots.push(await screenshot(`student-${shot}-${size}`))
    }
    const backHome = async () => {
      await act("document.querySelector('.sp-crumbs button').click()")
      await until(
        () => evaluate("!!document.querySelector('.student-overview')"),
        'Back to dashboard failed'
      )
    }
    await openService('البلاك بورد', 'بلاك بورد', 'blackboard')
    assert.ok(
      await evaluate("document.querySelector('.sp-card').textContent.includes('29')"),
      'Blackboard does not show the midterm saved by Faculty'
    )
    await backHome()
    await openService('تسجيل المقررات', 'تسجيل المقررات', 'registration')
    assert.ok(
      await evaluate(
        "document.querySelectorAll('.sp-card')[0].querySelectorAll('tbody tr').length===5"
      )
    )
    await backHome()
    await openService('بانر - الخدمات الذاتية', 'السجل الأكاديمي', 'records')
    assert.ok(
      await evaluate("document.querySelector('.sp-page').textContent.includes('إجازة دراسية')"),
      'Academic record does not show the status set by Student Affairs'
    )
    await backHome()
    await openService('التقويم الأكاديمي', 'التقويم الأكاديمي', 'calendar')
    assert.ok(
      await evaluate(
        `document.querySelector('.sp-page').textContent.includes(${JSON.stringify(appointmentDate)})`
      ),
      'Calendar does not show the appointment booked by Student Affairs'
    )
    const priorNavigation = await evaluate('performance.timeOrigin')
    await command('Page.reload')
    await until(
      () =>
        evaluate(
          "performance.timeOrigin !== " + priorNavigation +
            " && !!document.querySelector('.sp-page h2')?.textContent.includes('التقويم الأكاديمي')"
        ),
      'Service page was not restored after reload'
    )
    await backHome()
  }
  assert.deepEqual(errors, [])
  process.stdout.write(
    JSON.stringify(
      {
        passed: true,
        checks: [
          'invalid login',
          'three role routes',
          'all five staff sidebar profiles',
          'faculty navigation and grade edit',
          'administrative navigation, status, request and appointment forms',
          'cross-role propagation',
          'student assistant with model-generated badge',
          'GPA calculator',
          'mobile overflow',
          'student service pages and cross-role data consistency',
          'backend persistence and session conversation restoration',
          'no browser runtime errors',
        ],
        screenshots: [facultyScreenshot, affairsScreenshot, mobileScreenshot, ...serviceShots],
      },
      null,
      2
    ) + '\n'
  )
} finally {
  if (socket?.readyState === WebSocket.OPEN) {
    try {
      await command('Browser.close')
    } catch {
      /* browser may close the transport first */
    }
    socket.close()
  }
  browser.kill()
  vite.kill()
  await new Promise((resolve) => {
    backend.closeAllConnections()
    backend.close(resolve)
  })
  repository.close()
}

