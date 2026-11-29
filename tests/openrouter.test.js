import test from 'node:test'
import assert from 'node:assert/strict'
import { createAIProvider } from '../server/ai-provider.js'
import { createOpenRouter } from '../server/openrouter.js'
import { openAcademicDatabase } from '../server/database.js'
import { createAcademicService } from '../src/academic/service.js'
import { answerAcademicQuestion } from '../server/assistant.js'

const model = 'qwen/fixture:free',
  key = 'private-test-key'
const entry = {
  id: model,
  pricing: { prompt: '0', completion: '0' },
  supported_parameters: ['response_format', 'structured_outputs', 'reasoning'],
}
const response = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers })
const completion = (data) =>
  response({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(data) } }] })
const plan = (role) => ({
  topics:
    role === 'student'
      ? ['grades', 'assignments']
      : role === 'affairs'
        ? ['requests']
        : ['courses', 'grades', 'attendance', 'assignments'],
  courses: [],
  people: [],
  reuseSelection: false,
  status: 'all',
  offset: 0,
  scenario: [],
  answerIntent: role === 'student' ? 'studentAdvice' : 'cohortAssessment',
  cohortScope: 'allAssigned',
  recommendationCount: 3,
  limit: 0,
  ...(role === 'affairs' ? { campus: 'Dammam' } : {}),
})
const questions = {
  student:
    'بناءً على درجاتي في الاختبارات النصفية، وش المادة اللي أحتاج أركز عليها أكثر؟ وليش؟ وعطني ثلاث خطوات عملية أقدر أسويها لتحسين مستواي.',
  faculty:
    'كيف تقيّم مستوى الطلاب في مقرراتي بشكل عام؟ حلل نقاط القوة والضعف والمشكلات المشتركة واقترح ثلاث خطوات عملية.',
  affairs:
    'حلل الطلبات الطلابية في مركز الدمام، وحدد أكثر أنواع الطلبات تكرارًا، واقترح ثلاث توصيات لتحسين سرعة معالجتها.',
}
function generated(c) {
  const cite = (text, id) => ({ text, sourceIds: [id] })
  if (c.role === 'student') {
    const m = c.studentAdvice.lowestMidterms[0],
      task = c.studentAdvice.pendingOverdueAssignments[0]
    return {
      message: '',
      missingInformation: '',
      observations: [
        cite(
          `${m.courseId} يحتاج إلى تركيز أكبر لأن نتيجته ${m.score}/${m.outOf}، أي ${m.percentage}%، وهي الأدنى بين نتائجك المسجلة.`,
          m.sourceId
        ),
      ],
      recommendations: [
        cite(
          'مراجعة ورقة الاختبار المصححة وتحديد مواضع الخطأ قبل اختيار موضوعات التدريب.',
          m.sourceId
        ),
        cite(
          'مراجعة متطلبات الواجب المعلق المتأخر وإنجازه ثم التحقق من حالة تسليمه.',
          task.sourceId
        ),
        cite('حل تدريبات على الأخطاء المرصودة ومراجعة التصحيحات للتحقق من فهمها.', m.sourceId),
      ],
    }
  }
  const administrative = c.role === 'affairs',
    r = c.records.find((v) => v.sourceId === (administrative ? 'cohort:requests' : 'cohort:scope')),
    id = r.sourceId
  return {
    message: '',
    missingInformation: '',
    observations: [],
    cohortAssessment: {
      overall: cite(
        administrative
          ? `إجمالي الطلبات: ${r.requests}، عدد الطلبة: ${r.students}.`
          : `يشمل التحليل ${r.students} من الأسماء ضمن المقررات المصرح بها.`,
        id
      ),
      strengths: [
        cite(
          administrative
            ? 'تتيح حالات الطلبات المسجلة تنظيم المتابعة دون إثبات سرعة المعالجة.'
            : 'تتيح النتائج المسجلة تحديد مواضع الأداء الجيد دون استنتاج الدرجات النهائية.',
          id
        ),
      ],
      weaknesses: [
        cite(
          administrative
            ? 'الطلبات المعلقة تحتاج إلى متابعة، ولا تتوفر مقاييس زمن المعالجة.'
            : 'تحتاج مؤشرات الحضور المنخفض إلى متابعة موجهة.',
          administrative ? id : 'cohort:attendance'
        ),
      ],
      commonPatterns: [
        cite(
          administrative
            ? [...r.categories, ...r.statuses].map((v) => `${v.label}: ${v.count}`).join('، ')
            : 'تقارن المؤشرات المشتركة بين الحضور والاختبار دون افتراض علاقة سببية.',
          administrative ? id : 'cohort:patterns'
        ),
      ],
    },
    recommendations: administrative
      ? [
          cite('فرز الطلبات حسب الأنواع الأكثر تكرارًا ومراجعة الخطوة التالية لكل نوع.', id),
          cite('إعداد قائمة تحقق للمرفقات قبل الإحالة ومراجعة اكتمالها.', id),
          cite('مراجعة قائمة الطلبات المعلقة دوريًا وتوثيق الخطوة التالية لكل طلب.', id),
        ]
      : [
          cite('تنظيم مراجعة لورقة الاختبار النصفي ثم التحقق من تصحيح الأخطاء.', 'cohort:midterms'),
          cite('مراجعة تحديثات سجل الحضور وتحديد ما يحتاج إلى متابعة.', 'cohort:attendance'),
          cite(
            'فرز التسليمات المعلقة ومراجعة متطلبات إنجازها دون افتراض تمديد.',
            'cohort:assignments'
          ),
        ],
  }
}
test('provider configuration preserves Gemini default and rejects paid or automatic-router models', () => {
  assert.equal(createAIProvider({}).diagnostics().model, 'gemini-3.5-flash-lite')
  assert.equal(createAIProvider({ AI_PROVIDER: 'openrouter' }).provider, 'openrouter')
  assert.throws(() => createAIProvider({ AI_PROVIDER: 'other' }))
  for (const id of ['qwen/paid', 'openrouter/free', 'google/gemma-4-31b-it'])
    assert.throws(() => createOpenRouter({ model: id }))
  assert.doesNotThrow(() => createOpenRouter({ model: 'google/gemma-4-31b-it:free' }))
})
for (const role of ['student', 'faculty', 'affairs'])
  test(`Arabic ${role} analysis uses authorized SQLite evidence and shared constraints through OpenRouter`, async (t) => {
    const repository = openAcademicDatabase({ path: ':memory:' })
    t.after(() => repository.close())
    const service = createAcademicService({ repository }),
      session = service.login(
        { student: 's2300147', faculty: 'f1001', affairs: 'emp2001' }[role],
        { student: 'Demo@1234', faculty: 'Faculty@2026', affairs: 'Affairs@2026' }[role]
      )
    const bodies = []
    const engine = createOpenRouter({
      apiKey: key,
      fetchImpl: async (url, init) => {
        if (url.endsWith('/models')) return response({ data: [entry] })
        assert.equal(init.headers.Authorization, 'Bearer ' + key)
        const body = JSON.parse(init.body)
        bodies.push(body)
        assert.equal(body.model, model)
        assert.deepEqual(body.provider.max_price, { prompt: 0, completion: 0 })
        assert.equal(body.provider.allow_fallbacks, false)
        assert.equal(body.response_format.json_schema.schema.type, 'object')
        const input = JSON.parse(body.messages[1].content),
          context = input.currentAuthorizedContext
        if (!context) {
          assert.equal(input.catalog.role, role)
          assert.equal(input.catalog.names, undefined)
          return completion(plan(role))
        }
        assert.equal(context.role, role)
        assert.doesNotMatch(
          JSON.stringify(context),
          /Sara Ahmed|s2300147|"password"|"email"|Affairs@|Faculty@/i
        )
        if (role === 'student') {
          assert.ok(context.records.every((r) => !r.person || r.person === 'P001'))
          assert.equal(context.studentAdvice.lowestMidterms[0].courseId, 'STAT101')
        }
        if (role === 'faculty') {
          assert.ok(context.records.every((r) => !r.person))
          const view = service.view(session)
          assert.equal(context.records[0].students, view.students.length)
        }
        if (role === 'affairs') {
          assert.equal(context.records[0].campus, 'Dammam')
          assert.equal(context.records[0].requests, service.view(session).requests.length)
          assert.ok(context.records.every((r) => r.sourceId === 'cohort:requests'))
        }
        return completion(generated(context))
      },
    })
    const result = await answerAcademicQuestion({
      service,
      session,
      gemini: engine,
      question: questions[role],
    })
    assert.equal(result.generation.status, 'success', JSON.stringify(result.generation))
    assert.equal(result.sources.length > 0, true)
    assert.equal(bodies.length, 2)
    assert.equal(
      role === 'student' ? result.answer.includes('STAT101') : result.answer.includes('3. '),
      true
    )
    assert.equal(engine.diagnostics().model, model)
  })
test('catalogue selection fails closed on unavailable, paid or unverifiable Qwen entries', async () => {
  for (const data of [
    [],
    [{ ...entry, id: 'other/model:free' }],
    [{ ...entry, pricing: { prompt: '0.1', completion: '0' } }],
    [{ ...entry, pricing: { prompt: '', completion: null } }],
  ]) {
    let calls = 0
    const engine = createOpenRouter({
      apiKey: key,
      fetchImpl: async () => {
        calls++
        return response({ data })
      },
    })
    await assert.rejects(
      engine.plan({ question: 'مرحبا', catalog: {} }),
      (e) => e.category === 'model_unavailable'
    )
    assert.equal(calls, 1)
  }
})

test('explicit free non-Qwen model must match the catalogue and have zero pricing', async () => {
  const id = 'google/gemma-4-31b-it:free'
  for (const price of ['0', '0.1']) {
    let calls = 0
    const engine = createOpenRouter({
      apiKey: key,
      model: id,
      fetchImpl: async (url, init) => {
        if (url.endsWith('/models'))
          return response({
            data: [
              {
                ...entry,
                id,
                pricing: { prompt: price, completion: '0' },
                supported_parameters: ['response_format'],
              },
            ],
          })
        calls++
        const body = JSON.parse(init.body)
        assert.equal(body.model, id)
        assert.equal(body.response_format.type, 'json_object')
        assert.equal(body.provider.allow_fallbacks, false)
        assert.deepEqual(body.provider.max_price, { prompt: 0, completion: 0 })
        return completion(plan('affairs'))
      },
    })
    if (price === '0') {
      await engine.plan({ question: questions.affairs })
      assert.equal(calls, 1)
    } else {
      await assert.rejects(
        engine.plan({ question: questions.affairs }),
        (e) => e.category === 'model_unavailable'
      )
      assert.equal(calls, 0)
    }
  }
})
test('missing credentials, rate limits and upstream failures expose only safe categories', async () => {
  await assert.rejects(
    createOpenRouter().plan({ question: 'مرحبا' }),
    (e) => e.category === 'missing_configuration'
  )
  for (const [status, category] of [
    [401, 'credentials_or_access'],
    [402, 'account_restricted'],
    [404, 'model_unavailable'],
    [429, 'rate_limited'],
    [503, 'provider_unavailable'],
  ]) {
    let calls = 0
    const engine = createOpenRouter({
      apiKey: key,
      sleep: async () => {},
      fetchImpl: async (url) => {
        calls++
        return url.endsWith('/models')
          ? response({ data: [entry] })
          : response({ error: { code: status, message: key + ' sensitive record' } }, status, {
              'retry-after': '25',
            })
      },
    })
    await assert.rejects(engine.plan({ question: 'مرحبا' }), (e) => {
      assert.equal(e.category, category)
      assert.doesNotMatch(e.message, /private-test-key|sensitive/)
      if (status === 429) assert.equal(e.retryAfter, 25)
      return true
    })
    if (status === 429) {
      await assert.rejects(engine.plan({ question: 'مرحبا' }), (e) => e.category === 'rate_limited')
      assert.equal(calls, 2)
    }
  }
})
test('OpenRouter failure before planning never falls back to dumping academic records', async () => {
  const engine = createOpenRouter({ apiKey: key, fetchImpl: async () => response({ data: [] }) })
  const service = {
    chatCatalog: () => ({ role: 'affairs', names: {}, courses: [], capabilities: ['requests'] }),
    getVersion: () => 1,
    view: () => {
      throw Error('must not dump records')
    },
  }
  const r = await answerAcademicQuestion({
    service,
    session: {},
    gemini: engine,
    question: questions.affairs,
  })
  assert.equal(r.generation.status, 'model_unavailable')
  assert.deepEqual(r.sources, [])
})

test('invalid JSON, truncated replies, network failures and secret echoes are rejected', async () => {
  for (const mode of ['json', 'truncated', 'network', 'secret']) {
    const engine = createOpenRouter({
      apiKey: key,
      sleep: async () => {},
      fetchImpl: async (url) => {
        if (url.endsWith('/models')) return response({ data: [entry] })
        if (mode === 'network') throw new TypeError('fetch failed ' + key)
        if (mode === 'json')
          return response({ choices: [{ finish_reason: 'stop', message: { content: '{broken' } }] })
        if (mode === 'truncated')
          return response({ choices: [{ finish_reason: 'length', message: { content: '{}' } }] })
        return completion({ message: key })
      },
    })
    await assert.rejects(engine.plan({ question: 'مرحبا' }), (e) => {
      assert.equal(e.category, mode === 'network' ? 'network' : 'invalid_response')
      assert.doesNotMatch(e.message, /private-test-key/)
      return true
    })
  }
})

test('OpenRouter plans cannot bypass campus authorization or unsupported fact validation', async (t) => {
  const repository = openAcademicDatabase({ path: ':memory:' })
  t.after(() => repository.close())
  const service = createAcademicService({ repository }),
    session = service.login('emp2001', 'Affairs@2026')
  for (const mode of ['campus', 'fabrication']) {
    let generatedCalls = 0
    const engine = createOpenRouter({
      apiKey: key,
      fetchImpl: async (url, init) => {
        if (url.endsWith('/models')) return response({ data: [entry] })
        const input = JSON.parse(JSON.parse(init.body).messages[1].content)
        if (!input.currentAuthorizedContext)
          return completion({
            ...plan('affairs'),
            ...(mode === 'campus' ? { campus: 'Riyadh' } : {}),
          })
        generatedCalls++
        const result = generated(input.currentAuthorizedContext)
        result.cohortAssessment.overall.text = 'توجد 999999 طلبات مسجلة.'
        return completion(result)
      },
    })
    const run = () =>
      answerAcademicQuestion({ service, session, gemini: engine, question: questions.affairs })
    if (mode === 'campus') {
      await assert.rejects(run(), (e) => e.status === 403)
      assert.equal(generatedCalls, 0)
    } else {
      const result = await run()
      assert.equal(result.generation.status, 'invalid_response')
      assert.equal(result.generation.validationIssue, 'unsupported_number')
      assert.deepEqual(result.sources, [])
    }
  }
})
