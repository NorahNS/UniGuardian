import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createGemini } from './gemini.js'

const env = fileURLToPath(new URL('../.env', import.meta.url))
if (existsSync(env)) loadEnvFile(env)
const apiKey = process.env.GEMINI_API_KEY
if (!apiKey) {
  console.error('لم يُعثر على GEMINI_API_KEY في ملف البيئة الجذري.')
  process.exitCode = 1
} else {
  const root = fileURLToPath(new URL('../dist', import.meta.url))
  const walk = (directory) =>
    readdirSync(directory, { withFileTypes: true }).flatMap((item) =>
      item.isDirectory() ? walk(join(directory, item.name)) : [join(directory, item.name)]
    )
  const safe =
    !existsSync(root) ||
    !walk(root).some((path) => readFileSync(path).includes(Buffer.from(apiKey)))
  if (!safe) {
    console.error('فشل فحص حماية بيانات الاعتماد في ملفات البناء.')
    process.exitCode = 1
  } else if (process.argv.includes('--offline')) {
    console.log(
      'Credential exposure check passed. No key was printed and no provider request was made.'
    )
  } else {
    try {
      await createGemini({ apiKey, model: process.env.GEMINI_MODEL }).generate({
        question: 'قل مرحبًا باختصار دون أي معلومات شخصية.',
        context: {
          currentUser: { name: 'طالب' },
          facts: { help: 'A greeting only; no academic information is supplied.' },
          sourceIds: [],
        },
      })
      console.log(
        'Gemini connection succeeded. No credential was printed; the frontend build contains no API key.'
      )
    } catch (error) {
      console.error('Gemini connection check: ' + error.message)
      process.exitCode = 1
    }
  }
}
