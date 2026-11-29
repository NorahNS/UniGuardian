import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { loadEnvFile } from 'node:process'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { createAcademicService } from '../src/academic/service.js'
import { createPortalApp } from './app.js'
import { createAIProvider } from './ai-provider.js'
import { openAcademicDatabase } from './database.js'

export function startBackend() {
  const envFile = fileURLToPath(new URL('../.env', import.meta.url))
  if (existsSync(envFile)) loadEnvFile(envFile)
  const port = Number(process.env.API_PORT || 4001)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid API_PORT.')
  const gemini = createAIProvider(process.env)
  const legacyPath =
    process.env.ACADEMIC_DATA_FILE ||
    fileURLToPath(new URL('../.data/academic.json', import.meta.url))
  const path =
    process.env.ACADEMIC_DB_FILE ||
    fileURLToPath(new URL('../.data/academic.sqlite', import.meta.url))
  const repository = openAcademicDatabase({ path, legacyPath })
  const service = createAcademicService({ repository })
  return listenBackend({
    app: createPortalApp({ service, gemini }),
    repository,
    port,
    configured: gemini.diagnostics().configured,
  })
}

export function listenBackend({
  app,
  repository,
  port,
  configured = true,
  logger = console,
  ownerOfPort = findPortOwner,
  onFailure = () => {
    process.exitCode = 1
  },
}) {
  // Express invokes its listen callback on errors too. Use separate HTTP events
  // so a failed bind can never enter the successful-startup callback.
  const server = createServer(app)
  let released = false
  function release() {
    if (!released) {
      released = true
      repository.close()
    }
  }
  server.once('close', release)
  server.once('listening', () => {
    const address = server.address()
    if (!address || typeof address !== 'object') return
    logger.log('UniGuardian backend: http://127.0.0.1:' + address.port)
    if (!configured) logger.warn('المساعد غير متاح حتى إضافة مفتاح الخدمة إلى ملف البيئة.')
  })
  function failed(error) {
    release()
    if (error.code === 'EADDRINUSE') {
      let owner = 'unknown'
      try {
        owner = ownerOfPort(port)
      } catch {
        /* Owner inspection may be restricted. */
      }
      logger.error(
        'UniGuardian could not listen: EADDRINUSE on 127.0.0.1:' +
          port +
          ' (PID ' +
          owner +
          '). No process was stopped. If this is UniGuardian, use the existing instance; otherwise choose a verified free API_PORT and restart Vite to load the same setting.'
      )
    } else
      logger.error(
        'UniGuardian could not listen on 127.0.0.1:' +
          port +
          '. Check the local port and permissions. No process was stopped.'
      )
    onFailure(error)
  }
  server.once('error', failed)
  try {
    server.listen(port, '127.0.0.1')
  } catch (error) {
    failed(error)
  }
  return server
}

function findPortOwner(port) {
  if (process.platform !== 'win32') return 'unknown'
  const rows = execFileSync('netstat', ['-ano', '-p', 'tcp'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 2000,
  }).split(/\r?\n/)
  return (
    rows
      .map((line) => line.trim().split(/\s+/))
      .find((cols) => cols[1]?.endsWith(':' + port) && cols[3] === 'LISTENING')?.[4] || 'unknown'
  )
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
  startBackend()
