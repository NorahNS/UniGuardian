import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { openAcademicDatabase } from '../server/database.js'
import { createAcademicSeed } from '../src/academic/seed.js'
import { createAcademicService } from '../src/academic/service.js'
import { createPortalApp } from '../server/app.js'
import { fixtureGemini } from './helpers/assistant.js'

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'uniguardian-sqlite-'))
  const options = {
    path: join(directory, 'academic.sqlite'),
    legacyPath: join(directory, 'academic.json'),
  }
  t.after(async () => {
    if (options.cleanup) await options.cleanup()
    rmSync(directory, { recursive: true, force: true })
  })
  return options
}
test('normalized SQLite import preserves the complete seed exactly and is idempotent', (t) => {
  const options = fixture(t),
    data = createAcademicSeed()
  let repository = openAcademicDatabase(options)
  assert.deepEqual(repository.load(), data)
  repository.close()
  repository = openAcademicDatabase({
    ...options,
    seed: () => {
      throw new Error('Must not reseed')
    },
  })
  assert.deepEqual(repository.load(), data)
  repository.close()
  const sql = new DatabaseSync(options.path)
  assert.equal(sql.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
  assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), [])
  assert.equal(sql.prepare('SELECT count(*) AS n FROM schema_migrations').get().n, 1)
  sql.close()
})
test('existing JSON changes are imported exactly once and the source file remains unchanged', (t) => {
  const options = fixture(t),
    data = createAcademicSeed()
  data.grades[0].score = 19
  const original = JSON.stringify(data)
  writeFileSync(options.legacyPath, original)
  let repository = openAcademicDatabase(options)
  assert.deepEqual(repository.load(), data)
  assert.equal(readFileSync(options.legacyPath, 'utf8'), original)
  const service = createAcademicService({ repository })
  service.grade(service.login('f1001', 'Faculty@2026'), 'GRD001', 26)
  repository.close()
  writeFileSync(options.legacyPath, JSON.stringify(createAcademicSeed()))
  repository = openAcademicDatabase(options)
  assert.equal(repository.load().grades[0].score, 26)
  repository.close()
  // Initial import did not rewrite legacy JSON; subsequent edits here are test fixtures only.
  assert.notEqual(readFileSync(options.legacyPath, 'utf8'), original)
})
test('malformed or unmapped JSON cannot silently fall back or mark initialization complete', (t) => {
  const options = fixture(t)
  writeFileSync(options.legacyPath, '{broken')
  assert.throws(() => openAcademicDatabase(options))
  const data = createAcademicSeed()
  data.students[0].profile.extra = 'must not be lost'
  writeFileSync(options.legacyPath, JSON.stringify(data))
  assert.throws(() => openAcademicDatabase(options), /Unmapped/)
  writeFileSync(options.legacyPath, JSON.stringify(createAcademicSeed()))
  const repository = openAcademicDatabase(options)
  assert.deepEqual(repository.load(), createAcademicSeed())
  repository.close()
})
test('a separate Node process sees committed grades, audit and notifications after restart', (t) => {
  const options = fixture(t),
    repository = openAcademicDatabase(options)
  const service = createAcademicService({ repository })
  service.grade(service.login('f1001', 'Faculty@2026'), 'GRD001', 28)
  const snapshot = repository.load()
  repository.close()
  const script = `import {openAcademicDatabase} from './server/database.js';const r=openAcademicDatabase({path:process.argv[1]});console.log(JSON.stringify(r.load()));r.close();`
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script, options.path], {
    encoding: 'utf8',
    windowsHide: true,
  })
  assert.equal(child.status, 0, child.stderr)
  assert.deepEqual(JSON.parse(child.stdout), snapshot)
  assert.equal(snapshot.grades[0].score, 28)
  assert.equal(snapshot.audit.at(-1).targetId, 'GRD001')
})
test('SQLite rejects orphan records, invalid scores, cross-section submissions and invalid audit targets', (t) => {
  const options = fixture(t),
    repository = openAcademicDatabase(options)
  repository.close()
  const sql = new DatabaseSync(options.path)
  sql.exec('PRAGMA foreign_keys=ON')
  assert.throws(
    () => sql.prepare('UPDATE grades SET enrollmentId=? WHERE id=?').run('missing', 'GRD001'),
    /FOREIGN KEY/
  )
  assert.throws(() => sql.prepare('UPDATE grades SET score=31 WHERE id=?').run('GRD001'), /CHECK/)
  assert.throws(
    () => sql.prepare('UPDATE submissions SET assignmentId=? WHERE id=?').run('ASN002', 'SUB001'),
    /section/
  )
  assert.throws(
    () => sql.prepare('UPDATE audit SET targetId=? WHERE id=?').run('missing', 'AUD001'),
    /audit target/
  )
  assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), [])
  sql.close()
})
test('SQLite reads refresh across independent connections and unauthorized writes roll back atomically', (t) => {
  const options = fixture(t),
    first = openAcademicDatabase(options),
    second = openAcademicDatabase(options)
  const service = createAcademicService({ repository: first }),
    other = createAcademicService({ repository: second })
  const student = service.login('s2300147', 'Demo@1234'),
    faculty = other.login('f1001', 'Faculty@2026')
  const initial = first.load()
  assert.throws(() => service.grade(student, 'GRD001', 0), /صلاحية/)
  assert.deepEqual(first.load(), initial)
  other.grade(faculty, 'GRD001', 25)
  assert.equal(service.view(student).studentData.courses[0].midterm.score, 25)
  const before = service.getVersion(),
    sql = new DatabaseSync(options.path)
  sql.prepare('UPDATE grades SET score=24 WHERE id=?').run('GRD001')
  sql.close()
  assert.equal(service.view(student).studentData.courses[0].midterm.score, 24)
  assert.ok(service.getVersion() > before)
  first.close()
  second.close()
})
test('a failed SQL write rolls back grades, notifications, audit and revision together', (t) => {
  const options = fixture(t),
    repository = openAcademicDatabase(options)
  const service = createAcademicService({ repository }),
    faculty = service.login('f1001', 'Faculty@2026')
  const before = repository.load(),
    revision = repository.getVersion(),
    sql = new DatabaseSync(options.path)
  sql.exec(
    "CREATE TRIGGER reject_notification BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT,'Simulated disk write failure'); END"
  )
  assert.throws(() => service.grade(faculty, 'GRD001', 20), /Simulated/)
  assert.deepEqual(repository.load(), before)
  assert.equal(repository.getVersion(), revision)
  sql.exec('DROP TRIGGER reject_notification')
  sql.close()
  repository.close()
})
test('all academic mutation types persist without changing unrelated records', (t) => {
  const options = fixture(t),
    repository = openAcademicDatabase(options)
  const service = createAcademicService({ repository, now: () => '2026-11-14T09:00:00+03:00' })
  const faculty = service.login('f1001', 'Faculty@2026'),
    employee = service.login('emp2001', 'Affairs@2026')
  const view = service.view(faculty)
  const submission = view.submissions.find((s) => s.submittedAt)
  service.gradeSubmission(faculty, submission.id, 17)
  service.updateAttendance(faculty, view.attendance[0].id, 10)
  const request = service.view(employee).requests.find((r) => r.status === 'pending')
  service.decideRequest(employee, request.id, 'approved', 'تمت مراجعة السجلات')
  service.updateStatus(employee, 'STU001', 'Probation')
  service.scheduleAppointment(employee, 'STU001', '2026-12-01', '14:00', 'متابعة أكاديمية')
  const appointment = service.view(employee).appointments.find((a) => a.date === '2026-12-01')
  service.updateAppointment(employee, appointment.id, 'completed')
  service.markNotification(employee, service.view(employee).notifications[0].id)
  const expected = repository.load()
  repository.close()
  const reopened = openAcademicDatabase(options)
  assert.deepEqual(reopened.load(), expected)
  assert.equal(expected.students[0].academic.cumulativeGPA, 3.45)
  assert.equal(expected.requests.find((r) => r.id === request.id).status, 'approved')
  reopened.close()
})
test('database-backed HTTP authentication, campus permissions and chat reflect committed SQL updates', async (t) => {
  const options = fixture(t),
    repository = openAcademicDatabase(options)
  const service = createAcademicService({ repository })
  const app = createPortalApp({ service, gemini: fixtureGemini() })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  options.cleanup = async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
    repository.close()
  }
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  async function request(path, body, auth = {}) {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...auth },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get('set-cookie')?.split(';')[0],
    }
  }
  async function login(username, password) {
    const result = await request('/auth/login', { username, password })
    assert.equal(result.status, 200)
    return { Cookie: result.cookie, 'X-CSRF-Token': result.data.csrfToken }
  }
  assert.equal((await request('/chat', { message: 'درجاتي' })).status, 401)
  const student = await login('s2300147', 'Demo@1234'),
    faculty = await login('f1001', 'Faculty@2026')
  assert.equal(
    (await request('/portal/actions', { action: 'grade', args: ['GRD001', 29] }, faculty)).status,
    200
  )
  let answer = await request('/chat', { message: 'كم جبت في STAT101؟' }, student)
  assert.equal(answer.status, 200)
  assert.match(answer.data.answer, /29\/30/)
  assert.equal(answer.data.generation.status, 'success')
  const sql = new DatabaseSync(options.path)
  sql.prepare('UPDATE grades SET score=23 WHERE id=?').run('GRD001')
  sql.close()
  answer = await request('/chat', { message: 'كم جبت في STAT101؟' }, student)
  assert.match(answer.data.answer, /23\/30/)
  assert.equal((await request('/chat', { message: 'درجات S2600002' }, student)).status, 403)
  assert.equal(
    (await request('/portal/actions', { action: 'grade', args: ['GRD002', 0] }, faculty)).status,
    403
  )
  for (const [id, campus] of [
    ['emp2001', 'Dammam'],
    ['emp2002', 'Riyadh'],
  ]) {
    const employee = await login(id, 'Affairs@2026'),
      view = await request('/portal/view', null, employee)
    assert.ok(view.data.view.students.every((s) => s.profile.learningCenter === campus))
    assert.equal((await request('/chat', { message: 'درجات الطلاب' }, employee)).status, 403)
  }
  console.log('SQLite → authenticated action/SQL → authorized retrieval → HTTP chat: verified')
})
