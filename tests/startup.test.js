import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { listenBackend } from '../server/index.js'

function fixture() {
  const logs = [],
    errors = [],
    warnings = []
  let closes = 0
  return {
    logs,
    errors,
    warnings,
    get closes() {
      return closes
    },
    repository: {
      close() {
        closes++
      },
    },
    logger: {
      log: (m) => logs.push(m),
      error: (m) => errors.push(m),
      warn: (m) => warnings.push(m),
    },
  }
}
const app = (_req, res) => {
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify({ ok: true, application: 'uniguardian' }))
}

test('successful startup logs only after listening and releases storage once on close', async (t) => {
  const f = fixture(),
    server = listenBackend({
      app,
      port: 0,
      ...f,
      onFailure: () => assert.fail('Unexpected listen failure'),
    })
  t.after(() => server.close())
  await once(server, 'listening')
  const port = server.address().port
  assert.equal(f.logs.length, 1)
  assert.match(f.logs[0], new RegExp(':' + port + '$'))
  assert.deepEqual(await (await fetch('http://127.0.0.1:' + port)).json(), {
    ok: true,
    application: 'uniguardian',
  })
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  assert.equal(f.closes, 1)
  assert.equal(f.errors.length, 0)
})
test('EADDRINUSE reports the owner, never logs success or dereferences a null address, and leaves the owner running', async (t) => {
  const owner = listenBackend({
    app,
    port: 0,
    ...fixture(),
    onFailure: () => assert.fail('Owner should start'),
  })
  await once(owner, 'listening')
  t.after(() => {
    owner.closeAllConnections()
    owner.close()
  })
  const port = owner.address().port,
    f = fixture()
  let fail
  const failure = new Promise((resolve) => {
    fail = resolve
  })
  const server = listenBackend({ app, port, ...f, ownerOfPort: () => 4321, onFailure: fail })
  const error = await failure
  assert.equal(error.code, 'EADDRINUSE')
  assert.equal(server.address(), null)
  assert.equal(f.logs.length, 0)
  assert.equal(f.closes, 1)
  assert.match(f.errors[0], /EADDRINUSE/)
  assert.match(f.errors[0], /PID 4321/)
  assert.deepEqual(await (await fetch('http://127.0.0.1:' + port)).json(), {
    ok: true,
    application: 'uniguardian',
  })
})
test('owner lookup failures do not obscure the listen error and synchronous failures release storage', async (t) => {
  const owner = listenBackend({
    app,
    port: 0,
    ...fixture(),
    onFailure: () => assert.fail('Owner should start'),
  })
  await once(owner, 'listening')
  t.after(() => {
    owner.closeAllConnections()
    owner.close()
  })
  const f = fixture()
  let fail
  const failure = new Promise((resolve) => {
    fail = resolve
  })
  listenBackend({
    app,
    port: owner.address().port,
    ...f,
    ownerOfPort: () => {
      throw new Error('Restricted')
    },
    onFailure: fail,
  })
  assert.equal((await failure).code, 'EADDRINUSE')
  assert.match(f.errors[0], /PID unknown/)
  const invalid = fixture()
  let code
  assert.doesNotThrow(() =>
    listenBackend({
      app,
      port: -1,
      ...invalid,
      onFailure: (error) => {
        code = error.code
      },
    })
  )
  assert.equal(code, 'ERR_SOCKET_BAD_PORT')
  assert.equal(invalid.closes, 1)
  assert.equal(invalid.logs.length, 0)
})
