import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openAcademicDatabase, retrievalQueries } from './database.js'
import { academicSelects } from './academic-queries.js'

const envFile = fileURLToPath(new URL('../.env', import.meta.url))
if (existsSync(envFile)) loadEnvFile(envFile)
const path = resolve(
  process.env.ACADEMIC_DB_FILE ||
    fileURLToPath(new URL('../.data/academic.sqlite', import.meta.url))
)
if (process.argv.includes('--init')) {
  const legacyPath =
    process.env.ACADEMIC_DATA_FILE ||
    fileURLToPath(new URL('../.data/academic.json', import.meta.url))
  const repository = openAcademicDatabase({ path, legacyPath })
  repository.close()
}
// Inspection never initializes or changes an existing database.
const sql = new DatabaseSync(path, { readOnly: true })
try {
  const tables = sql
    .prepare(
      "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    )
    .all()
    .map((r) => r.name)
  const counts = Object.fromEntries(
    tables.map((table) => [
      table,
      sql.prepare('SELECT COUNT(*) AS count FROM "' + table + '"').get().count,
    ])
  )
  console.log(
    JSON.stringify(
      {
        path,
        integrity: sql.prepare('PRAGMA integrity_check').all(),
        foreignKeyErrors: sql.prepare('PRAGMA foreign_key_check').all(),
        migrations: sql.prepare('SELECT * FROM schema_migrations').all(),
        importSource: sql.prepare("SELECT value FROM app_metadata WHERE key='import_source'").get()
          ?.value,
        counts,
        ...(process.argv.includes('--queries')
          ? { retrievalQueries, chatSelects: academicSelects }
          : {}),
      },
      null,
      2
    )
  )
} finally {
  sql.close()
}
