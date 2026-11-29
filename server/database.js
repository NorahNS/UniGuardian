import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { createAcademicSeed } from '../src/academic/seed.js'
import { validateAcademicData } from '../src/academic/validate.js'
import { columns } from './sqlite-schema.js'
import { readChatCatalog, readAcademicContext, readGpaData } from './academic-queries.js'

const tables = Object.keys(columns)
const quote = (name) => '"' + name + '"'
// Fixed snapshot queries for dashboard projections and transactional validation.
// Chat uses the narrower, role-scoped SELECTs in academic-queries.js instead.
export const retrievalQueries = Object.fromEntries(
  tables.map((table) => [
    table,
    `SELECT ${Object.keys(columns[table]).map(quote).join(', ')} FROM ${quote(table)} ORDER BY rowid`,
  ])
)

function flatten(data) {
  const result = Object.fromEntries(tables.map((t) => [t, []]))
  for (const [table, rows] of Object.entries(data)) {
    if (!Array.isArray(rows)) continue
    if (table === 'students')
      for (const { profile, academic, ...student } of rows) {
        result.students.push(student)
        result.student_profiles.push({ id: student.id, ...profile })
        result.student_academics.push({ id: student.id, ...academic })
      }
    else if (table === 'users')
      for (const { aliases, entityId, ...user } of rows) {
        result.users.push({
          ...user,
          studentId: null,
          facultyId: null,
          employeeId: null,
          [{ student: 'studentId', faculty: 'facultyId', affairs: 'employeeId' }[user.role]]:
            entityId,
        })
        aliases.forEach((alias, index) =>
          result.user_aliases.push({ id: user.id + ':' + index, userId: user.id, alias })
        )
      }
    else
      result[table] = rows.map((row) => ({
        ...row,
        ...(table === 'notifications' ? { read: Number(row.read) } : {}),
      }))
  }
  // Reject unrepresented fields rather than silently dropping them during migration.
  for (const [table, rows] of Object.entries(result))
    for (const row of rows) {
      if (Object.keys(row).some((key) => !Object.hasOwn(columns[table], key)))
        throw new Error('Unmapped academic field in ' + table)
    }
  return result
}

export function openAcademicDatabase({ path, legacyPath, seed = createAcademicSeed } = {}) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const connection = new DatabaseSync(path)
  try {
    connection.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;')
    connection.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, appliedAt TEXT NOT NULL)'
    )
    // One writer initializes/migrates at a time; failures roll back the schema and import.
    connection.exec('BEGIN IMMEDIATE')
    try {
      const versions = connection
        .prepare('SELECT version FROM schema_migrations ORDER BY version')
        .all()
      if (versions.some((row) => row.version > 1))
        throw new Error('Database schema is newer than this application')
      if (!versions.length) {
        connection.exec(
          readFileSync(new URL('./migrations/001_academic.sql', import.meta.url), 'utf8')
        )
        connection
          .prepare('INSERT INTO schema_migrations VALUES (?, ?)')
          .run(1, new Date().toISOString())
      }
      const initialized = connection
        .prepare("SELECT value FROM app_metadata WHERE key='initialized'")
        .get()
      if (!initialized) {
        // Never silently replace a malformed existing JSON save with seed records.
        const source = legacyPath && existsSync(legacyPath) ? 'json' : 'seed'
        const data = source === 'json' ? JSON.parse(readFileSync(legacyPath, 'utf8')) : seed()
        validateAcademicData(data)
        writeRows(flatten(data))
        for (const [key, value] of Object.entries({
          version: data.version,
          semester: data.semester,
        })) {
          connection.prepare('INSERT INTO app_metadata VALUES (?, ?)').run(key, String(value))
        }
        if (!isDeepStrictEqual(load(), data))
          throw new Error('SQLite import verification failed: source records differ')
        connection.prepare('INSERT INTO app_metadata VALUES (?, ?)').run('import_source', source)
        connection
          .prepare('INSERT INTO app_metadata VALUES (?, ?)')
          .run('initialized', new Date().toISOString())
      }
      if (connection.prepare('PRAGMA foreign_key_check').all().length)
        throw new Error('SQLite foreign-key validation failed')
      validateAcademicData(load())
      connection.exec('COMMIT')
    } catch (error) {
      connection.exec('ROLLBACK')
      throw error
    }
  } catch (error) {
    connection.close()
    throw error
  }

  function writeRows(next, previous = {}) {
    for (const table of tables) {
      const keys = Object.keys(columns[table])
      const sql = `INSERT INTO ${quote(table)} (${keys.map(quote)}) VALUES (${keys.map(() => '?')}) ON CONFLICT(id) DO UPDATE SET ${keys
        .filter((k) => k !== 'id')
        .map((k) => `${quote(k)}=excluded.${quote(k)}`)
        .join(',')}`
      const statement = connection.prepare(sql)
      const old = new Map((previous[table] || []).map((row) => [row.id, row]))
      for (const row of next[table]) {
        if (!isDeepStrictEqual(row, old.get(row.id)))
          statement.run(...keys.map((k) => row[k] ?? null))
        old.delete(row.id)
      }
      for (const id of old.keys())
        connection.prepare(`DELETE FROM ${quote(table)} WHERE id=?`).run(id)
    }
  }
  function load() {
    // A consistent SQLite read transaction, including when another connection commits.
    const ownTransaction = !connection.isTransaction
    if (ownTransaction) connection.exec('BEGIN')
    try {
      const raw = Object.fromEntries(
        tables.map((t) => [
          t,
          connection
            .prepare(retrievalQueries[t])
            .all()
            .map((row) => ({ ...row })),
        ])
      )
      const metadata = Object.fromEntries(
        connection
          .prepare('SELECT key,value FROM app_metadata')
          .all()
          .map((r) => [r.key, r.value])
      )
      const data = { version: Number(metadata.version), semester: metadata.semester }
      for (const table of Object.keys(createAcademicShape)) data[table] = raw[table]
      data.users = raw.users.map(({ studentId, facultyId, employeeId, ...user }) => ({
        ...user,
        entityId: studentId || facultyId || employeeId,
        aliases: raw.user_aliases.filter((a) => a.userId === user.id).map((a) => a.alias),
      }))
      data.students = raw.students.map((student) => ({
        ...student,
        profile: withoutId(raw.student_profiles.find((p) => p.id === student.id)),
        academic: withoutId(raw.student_academics.find((a) => a.id === student.id)),
      }))
      data.notifications = raw.notifications.map((n) => ({ ...n, read: Boolean(n.read) }))
      if (ownTransaction) connection.exec('COMMIT')
      return data
    } catch (error) {
      if (ownTransaction) connection.exec('ROLLBACK')
      throw error
    }
  }
  return {
    load,
    loginAccount: (login, password) =>
      connection
        .prepare(
          'SELECT id,login,role,COALESCE(studentId,facultyId,employeeId) AS entityId FROM users WHERE password=? AND (login=? OR id IN (SELECT userId FROM user_aliases WHERE alias=?))'
        )
        .get(password, login, login),
    sessionUser: (userId) => connection.prepare('SELECT id,role FROM users WHERE id=?').get(userId),
    gpaData: (userId) => readGpaData(connection, userId),
    chatCatalog: (userId) => readChatCatalog(connection, userId),
    chatRecords(userId, plan) {
      connection.exec('BEGIN')
      try {
        const result = readAcademicContext(connection, userId, plan)
        connection.exec('COMMIT')
        return result
      } catch (error) {
        connection.exec('ROLLBACK')
        throw error
      }
    },
    begin: () => connection.exec('BEGIN IMMEDIATE'),
    commit: () => connection.exec('COMMIT'),
    rollback: () => {
      if (connection.isTransaction) connection.exec('ROLLBACK')
    },
    save(previous, next) {
      validateAcademicData(next)
      writeRows(flatten(next), flatten(previous))
    },
    getVersion: () =>
      Number(connection.prepare("SELECT value FROM app_metadata WHERE key='revision'").get().value),
    close: () => connection.close(),
  }
}
const createAcademicShape = Object.fromEntries(
  tables
    .filter((t) => !['student_profiles', 'student_academics', 'user_aliases'].includes(t))
    .map((t) => [t, true])
)
function withoutId(row) {
  const { id: _id, ...fields } = row
  void _id
  return fields
}
