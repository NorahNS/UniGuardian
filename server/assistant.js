import { createHash } from 'node:crypto'
import { calculateScenario, gradePoints } from '../src/gpa.js'
import { normalizeQuestion, languageOf, requestedCourseCodes } from './language.js'
import { retrieveContext } from './retrieval.js'
import { renderAcademicAnswer } from './answers.js'
import { geminiError } from './gemini.js'
import { messages, PortalError } from './errors.js'

const invalid = (validationIssue = 'schema', detail = '') => {
  const error = new PortalError(502, messages.empty, { category: 'invalid_response' })
  error.validationIssue = validationIssue
  // Internal only (used to build a precise corrective prompt); never sent to the browser.
  error.validationDetail = String(detail).slice(0, 220)
  throw error
}
const denied = () => {
  throw new PortalError(403, messages.permission)
}
export function anonymize(text, catalog) {
  let value = String(text)
  const entries = Object.entries(catalog.names)
    .flatMap(([alias, p]) =>
      [p.name, p.universityId, p.id].filter(Boolean).map((name) => ({ name, alias }))
    )
    .sort((a, b) => b.name.length - a.name.length)
  for (const { name, alias } of entries)
    value = value.replaceAll(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), alias)
  const firstNames = new Map()
  for (const [alias, p] of Object.entries(catalog.names)) {
    const first = p.name.replace(/^Dr\.\s*/i, '').split(' ')[0]
    for (const token of [first, ...(first === 'Sara' ? ['سارة', 'ساره'] : [])]) {
      const existing = firstNames.get(token)
      if (!existing) firstNames.set(token, { alias, id: p.id })
      else if (existing.id !== p.id) firstNames.set(token, { alias: null })
    }
  }
  for (const [name, { alias }] of firstNames)
    if (alias)
      value = value.replace(
        new RegExp(
          '(?<![\\p{L}\\p{N}])' +
            name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
            '(?![\\p{L}\\p{N}])',
          'giu'
        ),
        alias
      )
  return value.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email omitted]')
}
function restoreNames(text, catalog) {
  return text.replace(
    /\b(?:ACCOUNT_SELF|EMAIL_SELF|SELF|P\d{3}|F\d{3})\b/g,
    (alias) => catalog.tokens?.[alias] || catalog.names[alias]?.name || alias
  )
}
export function validatePlan(raw, catalog, previous = null, question = null) {
  if (
    !raw ||
    Object.keys(raw).some(
      (k) =>
        ![
          'topics',
          'courses',
          'people',
          'reuseSelection',
          'status',
          'offset',
          'scenario',
          'answerIntent',
          'limit',
          'cohortScope',
          'recommendationCount',
          'campus',
        ].includes(k)
    )
  )
    return invalid()
  // Only Student Affairs accounts have a campus. For other roles the model sometimes fills the
  // optional field anyway; it has no effect on their scope, so it is dropped rather than denied.
  if (raw.campus && catalog.role === 'affairs' && raw.campus !== catalog.campus) return denied()
  if (
    !Array.isArray(raw.topics) ||
    raw.topics.length > 4 ||
    !raw.topics.every((t) => typeof t === 'string')
  )
    return invalid()
  if (raw.topics.some((t) => !catalog.capabilities.includes(t))) return denied()
  for (const key of ['courses', 'people'])
    if (
      !Array.isArray(raw[key]) ||
      raw[key].length > 12 ||
      raw[key].some((v) => typeof v !== 'string')
    )
      return invalid()
  if (
    typeof raw.reuseSelection !== 'boolean' ||
    !['all', 'pending', 'approved', 'rejected'].includes(raw.status) ||
    !Number.isInteger(raw.offset) ||
    raw.offset < 0 ||
    raw.offset > 240
  )
    return invalid()
  const answerIntent =
      catalog.role === 'student' &&
      ['ranking', 'comparison', 'actionPlan'].includes(raw.answerIntent)
        ? 'studentAdvice'
        : raw.answerIntent || 'overview',
    limit = raw.limit || 0
  if (
    ![
      'overview',
      'ranking',
      'comparison',
      'actionPlan',
      'cohortAssessment',
      'studentAdvice',
    ].includes(answerIntent) ||
    !Number.isInteger(limit) ||
    limit < 0 ||
    limit > 12
  )
    return invalid()
  const plan = {
    ...raw,
    topics: [...new Set(raw.topics)],
    courses: raw.courses,
    people: [...new Set(raw.people)],
    scenario: raw.scenario || [],
    answerIntent,
    limit,
  }
  if (catalog.role !== 'affairs') delete plan.campus
  if (answerIntent === 'studentAdvice') {
    if (catalog.role !== 'student') return denied()
    const recommendationCount =
      raw.recommendationCount ?? (raw.answerIntent === 'actionPlan' ? 3 : 0)
    if (
      !Number.isInteger(recommendationCount) ||
      recommendationCount < 0 ||
      recommendationCount > 12
    )
      return invalid('student_recommendation_count')
    Object.assign(plan, {
      recommendationCount,
      offset: 0,
      limit: 0,
      topics: [
        'grades',
        'assignments',
        ...plan.topics.filter((t) => !['risk', 'grades', 'assignments'].includes(t)),
      ].slice(0, 4),
    })
  }
  if (answerIntent === 'cohortAssessment') {
    if (!['faculty', 'affairs'].includes(catalog.role)) return denied()
    const cohortScope = raw.cohortScope || 'allAssigned',
      recommendationCount = raw.recommendationCount ?? 3
    if (!['allAssigned', 'selectedGroup'].includes(cohortScope) || recommendationCount !== 3)
      return invalid(
        'cohort_contract',
        'cohortScope=' + cohortScope + ', recommendationCount=' + recommendationCount
      )
    if (raw.people.some((id) => !catalog.names[id])) return denied()
    Object.assign(plan, {
      cohortScope,
      recommendationCount,
      limit: 0,
      offset: 0,
      topics:
        catalog.role === 'affairs'
          ? ['requests']
          : ['courses', 'grades', 'attendance', 'assignments'],
    })
    if (cohortScope === 'allAssigned') Object.assign(plan, { people: [], reuseSelection: false })
  }
  if (plan.reuseSelection && previous) {
    const explicitPeople = question?.match(/\bP\d{3}\b/g) || []
    // A model's abbreviated output must never silently narrow a prior group.
    if (!explicitPeople.length)
      plan.people =
        catalog.role === 'faculty' && plan.offset !== (previous.offset || 0)
          ? (previous.paginationPeople ?? previous.people ?? [])
          : previous.people || []
    else if (!plan.people.length) plan.people = explicitPeople
    if (!requestedCourseCodes(question || '').length) plan.courses = previous.courses || []
  }
  if (['ranking', 'actionPlan'].includes(answerIntent) && catalog.capabilities.includes('risk'))
    plan.topics = ['risk', ...plan.topics.filter((t) => t !== 'risk')].slice(0, 4)
  if (
    plan.courses.some((code) => !catalog.courses.some((c) => c.code === code)) ||
    plan.people.some((id) => !/^P\d{3}$/.test(id) || !catalog.names[id])
  )
    return denied()
  if (question !== null) {
    const referenced = new Set(question.match(/\bP\d{3}\b/g) || [])
    if (raw.reuseSelection) for (const person of previous?.people || []) referenced.add(person)
    if (raw.people.some((person) => !referenced.has(person))) return invalid()
  }
  if (!Array.isArray(plan.scenario) || plan.scenario.length > 12) return invalid()
  if (plan.scenario.length) {
    if (catalog.role !== 'student') return denied()
    if (
      plan.scenario.some(
        (g) =>
          !g ||
          Object.keys(g).some((k) => !['course', 'grade'].includes(k)) ||
          !catalog.courses.some((c) => c.code === g.course) ||
          !Object.hasOwn(gradePoints, g.grade)
      )
    )
      return invalid()
    if (
      new Set(plan.scenario.map((g) => g.course)).size !== catalog.courses.length ||
      plan.scenario.length !== catalog.courses.length
    )
      return invalid()
  }
  return plan
}

export function addResponseContext(context, plan, catalog, previous) {
  if (plan.answerIntent === 'studentAdvice') {
    const grades = context.records.filter((r) => r.topic === 'grades' && r.kind === 'midterm')
    const minimum = grades.length ? Math.min(...grades.map((r) => r.percentage)) : null
    const lowest = grades.filter((r) => r.percentage === minimum)
    const courses = lowest.map((r) => r.courseId)
    const overdue = context.records.filter(
      (r) =>
        r.topic === 'assignments' &&
        courses.includes(r.courseId) &&
        r.submittedAt === null &&
        r.dueDate < context.dateInRiyadh
    )
    const expected = catalog.courses
      .filter((c) => !plan.courses.length || plan.courses.includes(c.code))
      .map((c) => c.code)
    const missing = expected.filter((code) => !grades.some((r) => r.courseId === code))
    context.studentAdvice = {
      sourceId: 'student:focus',
      topic: 'studentAdvice',
      comparedCourseCount: grades.length,
      expectedCourseCount: expected.length,
      missingCourses: missing,
      lowestCourses: courses,
      lowestMidterms: lowest.map((r) => ({
        courseId: r.courseId,
        score: r.score,
        outOf: r.outOf,
        percentage: r.percentage,
        sourceId: r.sourceId,
      })),
      pendingOverdueAssignments: overdue.map((r) => ({
        courseId: r.courseId,
        title: r.title,
        dueDate: r.dueDate,
        sourceId: r.sourceId,
      })),
      basis:
        'Lowest recorded midterm percentage among the requested enrolled courses; relative priority, not a failing grade or an official at-risk classification.',
    }
    context.records.push(context.studentAdvice)
    context.people = []
    context.responseRequirements = {
      intent: 'studentAdvice',
      requiredPeople: [],
      coverEveryPerson: false,
      personalizedActions: false,
      recommendationCount: plan.recommendationCount,
      focusCourses: courses,
      focusSourceIds: lowest.map((r) => r.sourceId),
      overdueSourceIds: overdue.map((r) => r.sourceId),
      scopeNoticeHandledByServer: true,
    }
    const truncated = context.pages.filter((p) => p.returned < p.total).map((p) => p.topic)
    context.coverage = {
      total: 1,
      availableCount: grades.length ? 1 : 0,
      availablePeople: [],
      missingPeople: [],
      peoplePartial: false,
      partial: missing.length > 0 || truncated.length > 0,
      truncatedTopics: truncated,
      missingCourses: missing,
      unshownCount: 0,
      scope: 'ownRecords',
    }
    return context
  }
  if (plan.answerIntent === 'cohortAssessment') {
    context.people = []
    context.responseRequirements = {
      intent: 'cohortAssessment',
      requiredPeople: [],
      coverEveryPerson: false,
      personalizedActions: false,
      recommendationCount: 3,
      sections: ['overall', 'strengths', 'weaknesses', 'commonPatterns'],
      noIndividualListings: true,
      scopeNoticeHandledByServer: true,
    }
    context.coverage = {
      ...context.aggregateCoverage,
      total: context.aggregateCoverage.students,
      availableCount: context.aggregateCoverage.students,
      availablePeople: [],
      missingPeople: [],
      peoplePartial: false,
      truncatedTopics: [],
      unshownCount: 0,
      scope: context.cohortScope,
    }
    return context
  }
  const available = [
    ...new Set(context.records.map((r) => r.person).filter((p) => /^P\d{3}$/.test(p || ''))),
  ]
  const expected = plan.people.length ? plan.people : available
  const missing = expected.filter((p) => !available.includes(p))
  const page = context.pages.find((p) => ['risk', 'students'].includes(p.topic))
  const total = Math.max(
    expected.length,
    page?.total || 0,
    plan.reuseSelection ? previous?.groupTotal || 0 : 0
  )
  const truncatedTopics = context.pages
    .filter((p) => p.returned < p.total || (p.offset || 0) > 0)
    .map((p) => p.topic)
  const targets = plan.limit ? available.slice(0, plan.limit) : available
  context.people = available.map((person) => ({
    person,
    gender: catalog.names[person]?.gender || null,
    referenceStyle: catalog.names[person]?.gender ? 'verifiedGender' : 'nameOnly',
  }))
  context.responseRequirements = {
    intent: plan.answerIntent,
    expectedPeople: expected,
    requiredPeople: catalog.role === 'student' ? [] : targets,
    coverEveryPerson:
      catalog.role !== 'student' &&
      (plan.topics.includes('risk') ||
        ['ranking', 'comparison', 'actionPlan'].includes(plan.answerIntent)),
    personalizedActions: catalog.role !== 'student' && plan.answerIntent === 'actionPlan',
    explicitLimit: plan.limit,
    scopeNoticeHandledByServer: true,
  }
  context.responseRequirements.focusByPerson = Object.fromEntries(
    targets.map((person) => {
      const kinds = [
        ...new Set(
          context.records
            .filter((r) => r.person === person && r.topic === 'risk')
            .flatMap((r) => (r.indicators || []).map((i) => i.kind))
        ),
      ]
      return [person, kinds.length ? kinds : ['routineReview']]
    })
  )
  context.coverage = {
    sourceId: 'coverage:group',
    topic: 'coverage',
    availablePeople: available,
    missingPeople: missing,
    availableCount: available.length,
    total,
    peoplePartial: missing.length > 0 || total > available.length,
    partial: missing.length > 0 || total > available.length || truncatedTopics.length > 0,
    truncatedTopics,
    requestedLimit: plan.limit,
    unshownCount: Math.max(0, available.length - targets.length),
  }
  if (context.advisoryPolicy) context.records.push(context.advisoryPolicy)
  if (available.length || expected.length) context.records.push(context.coverage)
  return context
}

export function neutralizeUnverifiedGender(result, context) {
  if (context.responseRequirements?.intent === 'cohortAssessment') {
    if (result.personalizedActions || !result.cohortAssessment || result.observations?.length)
      return invalid('cohort_shape')
    const assessment = result.cohortAssessment
    if (
      !assessment.overall ||
      ['strengths', 'weaknesses', 'commonPatterns'].some(
        (section) => !Array.isArray(assessment[section]) || !assessment[section].length
      )
    )
      return invalid('cohort_sections')
    result = {
      ...result,
      observations: [
        { ...assessment.overall, section: 'overall' },
        ...['strengths', 'weaknesses', 'commonPatterns'].flatMap((section) =>
          assessment[section].map((item) => ({ ...item, section }))
        ),
      ],
    }
    const summary =
      context.role === 'affairs' && context.records.find((r) => r.sourceId === 'cohort:requests')
    if (summary) {
      // Completeness is a deterministic presentation responsibility. Gemini still
      // supplies the assessment and actions; no extra repair call is necessary.
      const ar = /[\u0600-\u06ff]/.test(assessment.overall.text)
      const fields = [
        { label: ar ? 'إجمالي الطلبات' : 'Total requests', count: summary.requests },
        { label: ar ? 'عدد الطلبة' : 'Students', count: summary.students },
        ...[...summary.categories, ...summary.statuses].map((row) => ({
          label: ar ? row.label : row.category,
          count: row.count,
        })),
      ]
      result.observations.push({
        section: 'statistics',
        text: fields.map((row) => row.label + ': ' + row.count).join(ar ? '، ' : ', '),
        sourceIds: [summary.sourceId],
      })
    }
  }
  if (result.personalizedActions) {
    const expected = context.responseRequirements?.requiredPeople || []
    if (
      Object.keys(result.personalizedActions).some((person) => !expected.includes(person)) ||
      expected.some((person) => !result.personalizedActions[person])
    )
      return invalid('action_people')
    result = {
      ...result,
      recommendations: expected.map((person) => {
        const entry = result.personalizedActions[person]
        if (
          ['action', 'reason', 'followUp'].some(
            (key) => typeof entry[key] !== 'string' || !entry[key].trim()
          ) ||
          !Array.isArray(entry.sourceIds)
        )
          return invalid('action_fields')
        if (
          entry.focus &&
          !context.responseRequirements.focusByPerson?.[person]?.includes(entry.focus)
        )
          return invalid('unsupported_action_focus')
        const body = [entry.action, entry.reason, entry.followUp].join(' ')
        if ((body.match(/\bP\d{3}\b/g) || []).some((mentioned) => mentioned !== person))
          return invalid('cross_person_reference')
        const trim = (value) => value.trim().replace(/[.؛،\s]+$/u, '')
        const ar = /[\u0600-\u06ff]/.test(body)
        return {
          text:
            person +
            ': ' +
            trim(entry.action) +
            (ar ? '؛ السبب: ' : '; Reason: ') +
            trim(entry.reason) +
            (ar ? '؛ المتابعة: ' : '; Follow-up: ') +
            trim(entry.followUp) +
            '.',
          sourceIds: entry.sourceIds,
        }
      }),
    }
  }
  const genders = new Map((context.people || []).map((p) => [p.person, p.gender]))
  const clean = (text) =>
    text
      .replace(/^حضور\s+(P\d{3})\s*([—–-])/u, '$1 $2')
      .replace(/(للطالب(?:ة)?|الطالب(?:ة)?)\s+(P\d{3})\b/g, (match, title, person) => {
        if (!genders.has(person)) return match
        const gender = genders.get(person)
        if (!['female', 'male'].includes(gender))
          return (title.startsWith('لل') ? 'لـ' : '') + person
        return (
          (title.startsWith('لل') ? 'لل' : 'ال') +
          (gender === 'female' ? 'طالبة' : 'طالب') +
          ' ' +
          person
        )
      })
  return {
    ...result,
    observations: result.observations?.map((o) => ({ ...o, text: clean(o.text) })),
    recommendations: result.recommendations?.map((o) => ({ ...o, text: clean(o.text) })),
  }
}

function nestedObjects(value) {
  if (!value || typeof value !== 'object') return []
  return [value, ...Object.values(value).flatMap(nestedObjects)]
}

export function validateGroundedResponse(result, context) {
  if (
    !result ||
    !Array.isArray(result.observations) ||
    !Array.isArray(result.recommendations) ||
    typeof result.message !== 'string' ||
    typeof result.missingInformation !== 'string'
  )
    return invalid()
  if (
    result.observations.length > 32 ||
    result.recommendations.length > 24 ||
    JSON.stringify(result).length > 22000
  )
    return invalid()
  const sources = new Map(context.records.map((r) => [r.sourceId, r]))
  const all = JSON.stringify(context)
  if (context.responseRequirements?.intent === 'studentAdvice') {
    const requirement = context.responseRequirements
    if (
      requirement.recommendationCount &&
      result.recommendations.length !== requirement.recommendationCount
    )
      return invalid('student_recommendation_count')
    if (result.personalizedActions) return invalid('student_group_shape')
    if (
      requirement.focusCourses.some(
        (course) =>
          !result.observations.some(
            (item) =>
              typeof item.text === 'string' &&
              item.text.includes(course) &&
              item.sourceIds?.some(
                (id) => id === 'student:focus' || requirement.focusSourceIds.includes(id)
              )
          )
      )
    )
      return invalid('student_focus_missing')
    if (
      requirement.recommendationCount &&
      requirement.overdueSourceIds.length &&
      !result.recommendations.some((item) =>
        item.sourceIds?.some((id) => requirement.overdueSourceIds.includes(id))
      )
    )
      return invalid('student_overdue_action_missing')
  }
  if (context.responseRequirements?.intent === 'cohortAssessment') {
    if (result.recommendations.length !== 3 || result.personalizedActions)
      return invalid('cohort_recommendation_count')
    if (
      !context.responseRequirements.sections.every((section) =>
        result.observations.some((item) => item.section === section)
      )
    )
      return invalid('cohort_sections')
    if (/\b(?:P\d{3}|F\d{3}|STU\d{3}|S\d{7,9})\b/i.test(JSON.stringify(result)))
      return invalid('cohort_individual_listing')
    const prose = [
      result.message,
      result.missingInformation,
      ...result.observations.map((item) => item.text),
      ...result.recommendations.map((item) => item.text),
    ].join('\n')
    if (
      /[\uFFFDØÙ]/u.test(prose) ||
      [...prose].some(
        (char) => char.charCodeAt(0) < 32 && ![9, 10, 13].includes(char.charCodeAt(0))
      )
    )
      return invalid('malformed_text')
  }
  for (const [section, items] of [
    ['observations', result.observations],
    ['recommendations', result.recommendations],
  ])
    for (const item of items) {
      if (
        !item ||
        typeof item.text !== 'string' ||
        !item.text.trim() ||
        !Array.isArray(item.sourceIds) ||
        item.sourceIds.some((id) => !sources.has(id))
      )
        return invalid('source_or_item')
      if (section === 'observations' && !item.sourceIds.length) return invalid()
      const evidence = JSON.stringify(item.sourceIds.map((id) => sources.get(id)))
      const text = normalizeQuestion(item.text)
      // Dates and academic identifiers must exist in CURRENT authorized evidence.
      for (const date of text.match(/\d{4}-\d{2}-\d{2}/g) || [])
        if (!evidence.includes(date)) return invalid('unsupported_date', date)
      for (const id of item.text.match(
        /\b(?:P\d{3}|F\d{3}|STU\d{3}|S\d{7,9}|[A-Z]{2,5}\d{3})\b/g
      ) || [])
        if (!all.includes(id)) return invalid('unsupported_identifier', id)
      {
        const allowed = new Set(
          (
            normalizeQuestion(evidence + JSON.stringify(context.advisoryPolicy || {})).match(
              /\d+(?:\.\d+)?/g
            ) || []
          ).map(Number)
        )
        const stripped = text.replace(/\b[a-z]+\d+\b/g, '').replace(/\d{4}-\d{2}-\d{2}/g, '')
        for (const n of stripped.match(/\d+(?:\.\d+)?/g) || [])
          if (!allowed.has(Number(n)))
            return invalid('unsupported_number', n + ' in observation: ' + item.text.slice(0, 120))
        for (const match of text.matchAll(
          /(\d+(?:\.\d+)?)\s*(?:\/|من|out of)\s*(\d+(?:\.\d+)?)/g
        )) {
          const requests =
            context.role === 'affairs' &&
            context.responseRequirements?.intent === 'cohortAssessment' &&
            item.sourceIds.includes('cohort:requests')
              ? sources.get('cohort:requests')
              : null
          const requestPair =
            requests &&
            Number(match[2]) === requests.requests &&
            [...requests.categories, ...requests.statuses].some(
              (row) => row.count === Number(match[1])
            )
          const pair = item.sourceIds
            .flatMap((id) => nestedObjects(sources.get(id)))
            .some(
              (r) =>
                (r.score === Number(match[1]) && r.outOf === Number(match[2])) ||
                (r.attended === Number(match[1]) && r.total === Number(match[2])) ||
                (r.gpaScale === Number(match[2]) &&
                  [r.cumulativeGPA, r.semesterGPA].some(
                    (n) => Number(n?.toFixed(2)) === Number(match[1])
                  ))
            )
          if (!pair && !requestPair)
            return invalid('unsupported_ratio', match[0] + ' in: ' + item.text.slice(0, 120))
        }
      }
    }
  for (const text of [result.message, result.missingInformation])
    if (/\d/.test(normalizeQuestion(text))) return invalid('uncited_number')
  if (context.role === 'affairs' && context.responseRequirements?.intent === 'cohortAssessment') {
    const summary = context.records.find((r) => r.sourceId === 'cohort:requests')
    if (summary) {
      // Check label/count pairs, not just the presence of allowed numbers:
      // swapped statuses and omitted tied categories must not pass as complete.
      const entries = [
        { labels: ['إجمالي الطلبات', 'Total requests'], count: summary.requests },
        { labels: ['عدد الطلبة', 'Students'], count: summary.students },
        ...[...summary.categories, ...summary.statuses].map((row) => ({
          labels: [row.label, row.category],
          count: row.count,
        })),
      ]
      const prose = normalizeQuestion(
        result.observations
          .filter((o) => o.sourceIds.includes(summary.sourceId))
          .map((o) => o.text)
          .join('\n')
      )
      for (const entry of entries) {
        const found = entry.labels.some((label) => {
          const escaped = normalizeQuestion(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          return new RegExp(
            '(?<![\\p{L}\\p{N}])' + escaped + '\\s*[:：=–—-]\\s*' + entry.count + '(?!\\d|\\.\\d)',
            'iu'
          ).test(prose)
        })
        if (!found) return invalid('request_statistics_incomplete')
      }
      if (result.recommendations.some((r) => !r.sourceIds.includes(summary.sourceId)))
        return invalid('request_action_evidence_missing')
    }
  }
  if (context.responseRequirements?.coverEveryPerson) {
    const requirement = context.responseRequirements
    const items = requirement.personalizedActions ? result.recommendations : result.observations
    const omitted = requirement.requiredPeople.filter(
      (person) =>
        !items.some(
          (item) =>
            new RegExp('\\b' + person + '\\b').test(item.text) &&
            item.sourceIds.some((id) => sources.get(id)?.person === person)
        )
    )
    if (omitted.length)
      throw new PortalError(
        502,
        'لم يكتمل تناول المجموعة المحددة في الرد؛ لا يمكن عرض ترتيب أو خطة جزئية على أنها مكتملة.',
        { category: 'incomplete_response' }
      )
    if (
      requirement.intent === 'ranking' &&
      context.advisoryPolicy &&
      !result.observations.some((item) => item.sourceIds.includes('risk:methodology'))
    )
      throw new PortalError(502, 'لم يوضّح الرد أساس الترتيب ومؤشر النقاط بما يكفي.', {
        category: 'incomplete_response',
      })
  }
  return result
}

export async function answerAcademicQuestion({
  service,
  session,
  gemini,
  question,
  history = [],
  previous = null,
  cache = new Map(),
  clock = Date.now,
}) {
  const catalog = service.chatCatalog(session),
    revision = service.getVersion()
  // Deterministic access checks for explicit identifiers happen before any API call.
  const normalized = normalizeQuestion(question)
  const ids = normalized.match(/\b(?:s\d{7,9}|stu\d{3}|p\d{3})\b/g) || []
  if (
    ids.some(
      (id) =>
        !Object.entries(catalog.names).some(([alias, p]) =>
          [alias, p.id, p.universityId].some((v) => v?.toLowerCase() === id)
        )
    )
  )
    return denied()
  if (requestedCourseCodes(question).some((code) => !catalog.courses.some((c) => c.code === code)))
    return denied()
  const safeQuestion = anonymize(question, catalog)
  // Retain only server-owned user utterances; old generated factual prose is not
  // sent back as evidence. The selection carries the exact conversation subjects.
  const safeHistory = history
    .filter((h) => h.role === 'user')
    .slice(-3)
    .map((h) => ({ role: 'user', text: anonymize(h.text, catalog) }))
  const cacheKey = (selection) =>
    createHash('sha256')
      .update(JSON.stringify({ revision, question: safeQuestion, selection }))
      .digest('hex')
  const key = cacheKey(previous)
  const cached = cache.get(key)
  if (cached && cached.expires > clock())
    return {
      ...cached.result,
      generation: {
        requested: true,
        status: 'cached',
        ...(cached.result.generation?.provider
          ? { provider: cached.result.generation.provider, model: cached.result.generation.model }
          : {}),
      },
    }
  let plan = null,
    context = null
  // trace records which provider and model really produced the plan and the answer.
  const trace = {}
  try {
    // A successful plan is kept briefly so a retry after a failed generation call does not
    // repeat (and re-bill) the planning call. The key includes the DB revision and selection.
    const planKey = 'plan:' + key
    const savedPlan = cache.get(planKey)
    const requestPlan = (correction) =>
      gemini.plan({
        question: safeQuestion,
        history: safeHistory,
        previous,
        trace,
        correction,
        catalog: {
          role: catalog.role,
          capabilities: catalog.capabilities,
          courses: catalog.courses,
          title: catalog.title,
          campus: catalog.campus,
        },
      })
    let raw = savedPlan && savedPlan.expires > clock() ? savedPlan.raw : await requestPlan(null)
    try {
      plan = validatePlan(raw, catalog, previous, safeQuestion)
    } catch (rejected) {
      // One bounded corrective retry for a structurally invalid plan; authorization denials
      // (403) and everything else still end the request. The validator itself is unchanged.
      if (rejected?.category !== 'invalid_response' || savedPlan) throw rejected
      raw = await requestPlan(
        'Your previous plan was rejected as invalid (' +
          (rejected.validationIssue || 'schema') +
          (rejected.validationDetail ? ': ' + rejected.validationDetail : '') +
          '). If the question asks WHICH students need support or to rank/prioritise individuals, use answerIntent ranking (not cohortAssessment); cohortAssessment requires cohortScope allAssigned or selectedGroup and recommendationCount exactly 3. people must be empty unless the question itself names an alias such as P001; courses only codes that appear in the catalog; follow the schema exactly.'
      )
      plan = validatePlan(raw, catalog, previous, safeQuestion)
    }
    cache.set(planKey, { raw, expires: clock() + 300000 })
    for (const k of [...cache.keys()].filter((k) => k.startsWith('plan:')).slice(0, -4))
      cache.delete(k)
    context = service.chatRecords(session, plan)
    addResponseContext(context, plan, catalog, previous)
    if (plan.scenario.length) {
      const data = service.chatGpaData(session)
      const calculated = calculateScenario(
        data,
        Object.fromEntries(plan.scenario.map((g) => [g.course, g.grade]))
      )
      context.records.push({
        sourceId: 'gpa:scenario',
        topic: 'gpa',
        id: 'scenario',
        ...calculated,
        semesterGPA: Number(calculated.semesterGPA.toFixed(2)),
        cumulativeGPA: Number(calculated.cumulativeGPA.toFixed(2)),
        gpaScale: 4,
        assumptions:
          'Estimated new credits; no repeated courses, grade replacement or unrecorded policy. Not an official GPA.',
      })
    }
    for (const page of context.pages)
      context.records.push({
        ...page,
        sourceId: 'summary:' + page.topic,
        topic: 'summary',
        recordTopic: page.topic,
      })
    if (JSON.stringify(context).length > 22000)
      throw new PortalError(400, 'يرجى تحديد المقرر أو مجموعة أصغر من الطلاب لتقديم تحليل أدق.')
    // Scrub any personal strings in notes/descriptions before external transfer.
    const safeContext = JSON.parse(anonymize(JSON.stringify(context), catalog))
    const generateOnce = async (avoid, correction) =>
      validateGroundedResponse(
        neutralizeUnverifiedGender(
          await gemini.generate({
            context: safeContext,
            question: safeQuestion,
            history: safeHistory,
            trace,
            correction,
            avoid,
          }),
          safeContext
        ),
        safeContext
      )
    // A reply with no message, observation, recommendation or missing-information text is blank,
    // not a successful answer.
    const generateChecked = async (avoid, correction) => {
      const result = await generateOnce(avoid, correction)
      const hasRecords = safeContext.records.some(
        (r) => !['summary', 'methodology', 'coverage'].includes(r.topic)
      )
      if (
        hasRecords &&
        !result.message?.trim() &&
        !result.missingInformation?.trim() &&
        !result.observations?.length &&
        !result.recommendations?.length
      )
        return invalid('empty_answer')
      return result
    }
    let generated
    try {
      generated = await generateChecked(null, null)
    } catch (rejected) {
      // One bounded corrective retry for output that failed grounding validation. The validator
      // is unchanged: the retry must pass the same checks. Provider errors are not retried here.
      if (rejected?.category !== 'invalid_response' || !rejected.validationIssue) throw rejected
      generated = await generateChecked(
        trace.generate,
        'Your previous JSON was rejected by validation code "' +
          rejected.validationIssue +
          '"' +
          (rejected.validationDetail ? ' (' + rejected.validationDetail + ')' : '') +
          '. Every number, ratio and date in an item must appear verbatim in the records listed in the sourceIds of that same item; do not round, derive, average or combine numbers, and cite the exact record that holds each figure (or omit the figure). Regenerate it. If the requested information does not exist in the authorized records, say so in missingInformation (no digits) instead of returning nothing. Keep message and missingInformation empty or free of digits and factual claims; ' +
          'put every fact and number only in observations or recommendations, copied exactly from the cited records, ' +
          'each with valid sourceIds from currentAuthorizedContext.records.'
      )
    }
    if (service.getVersion() !== revision)
      throw new PortalError(
        409,
        'تغيرت السجلات أثناء إعداد الرد. أعد السؤال للاطلاع على البيانات المحدثة.'
      )
    const language = languageOf(question, previous?.language)
    const blocks = [generated.message]
    if (plan.answerIntent === 'cohortAssessment') {
      if (context.coverage.partial)
        blocks.push(
          language === 'ar'
            ? 'توجد سجلات ناقصة؛ الإحصاءات أدناه محسوبة من البيانات المتاحة فقط.'
            : 'Some records are missing; statistics use available data only.'
        )
      blocks.push(
        catalog.role === 'affairs'
          ? language === 'ar'
            ? 'نطاق التحليل: الطلبات المسجلة ضمن المركز المصرح به والفلاتر المحددة؛ لا تتوفر مقاييس مدة المعالجة أو أسباب التأخير.'
            : 'Scope: recorded requests in the authorized campus and selected filters; processing-time metrics and causes of delay are unavailable.'
          : language === 'ar'
            ? 'نطاق التقييم: المقررات والشعب المصرح بها، وفق درجات الاختبار النصفي والحضور والتسليمات المتاحة؛ الدرجات النهائية غير مسجلة.'
            : 'Scope: authorized courses and sections using recorded midterms, attendance and submissions; final grades are unavailable.'
      )
      const headings =
        language === 'ar'
          ? {
              overall: 'التقييم العام',
              strengths: 'نقاط القوة',
              weaknesses: 'نقاط تحتاج إلى تحسين',
              commonPatterns: 'المشكلات والأنماط المشتركة',
            }
          : {
              overall: 'Overall assessment',
              strengths: 'Strengths',
              weaknesses: 'Areas for improvement',
              commonPatterns: 'Common patterns',
            }
      const statistics = generated.observations.find((item) => item.section === 'statistics')
      if (statistics)
        blocks.push(
          (language === 'ar' ? 'ملخص الطلبات:\n' : 'Request summary:\n') + statistics.text
        )
      for (const section of context.responseRequirements.sections)
        blocks.push(
          headings[section] +
            ':\n' +
            generated.observations
              .filter((item) => item.section === section)
              .map((item) => '• ' + item.text)
              .join('\n')
        )
      blocks.push(
        (language === 'ar' ? 'ثلاث خطوات عملية مقترحة:' : 'Three proposed practical steps:') +
          '\n' +
          generated.recommendations.map((item, i) => i + 1 + '. ' + item.text).join('\n')
      )
      if (generated.missingInformation) blocks.push(generated.missingInformation)
    } else {
      if (context.coverage.peoplePartial)
        blocks.push(
          language === 'ar'
            ? `المتاح في هذا السياق ${context.coverage.availableCount} من ${context.coverage.total}؛ التحليل يخص السجلات المتاحة ولا يشمل ما لم يُسترجع.`
            : `This context contains ${context.coverage.availableCount} of ${context.coverage.total}; analysis covers the retrieved records only.`
        )
      else if (context.coverage.truncatedTopics.length)
        blocks.push(
          language === 'ar'
            ? 'بعض تفاصيل المقررات مسترجعة جزئيًا؛ التحليل مبني على الأدلة المعروضة.'
            : 'Some record details are paginated; analysis uses the evidence shown.'
        )
      if (context.coverage.unshownCount)
        blocks.push(
          language === 'ar'
            ? `عُرضت ${context.responseRequirements.requiredPeople.length} أسماء من ${context.coverage.availableCount} حسب العدد المطلوب، وحُفظت المجموعة كاملة للمتابعة.`
            : 'Only the requested number is shown; the full selected group is retained for follow-ups.'
        )
      if (generated.observations.length)
        blocks.push(
          (language === 'ar' ? 'السجلات وتحليلها:' : 'Records and analysis:') +
            '\n' +
            generated.observations.map((o) => '• ' + o.text).join('\n')
        )
      if (generated.recommendations.length)
        blocks.push(
          (language === 'ar'
            ? 'خطوات مقترحة:'
            : 'Suggested recommendations for review, not official decisions:') +
            '\n' +
            generated.recommendations.map((r) => '• ' + r.text).join('\n')
        )
      if (generated.missingInformation) blocks.push(generated.missingInformation)
    }
    // Pagination reuses the query scope, not the people displayed on this page.
    const selection = {
      ...plan,
      ...(catalog.role === 'faculty' && plan.answerIntent !== 'cohortAssessment'
        ? { paginationPeople: [...plan.people] }
        : {}),
      people: context.coverage.availablePeople.length
        ? context.coverage.availablePeople
        : plan.people,
      scenario: [],
      language,
      groupTotal: context.coverage.total,
    }
    const result = {
      answer: restoreNames(blocks.filter(Boolean).join('\n\n'), catalog),
      selection,
      memoryQuestion: safeQuestion,
      sources: [
        ...new Set(
          [...generated.observations, ...generated.recommendations].flatMap((o) => o.sourceIds)
        ),
      ],
      coverage: context.coverage,
      generation: {
        requested: true,
        status: 'success',
        ...(trace.generate
          ? { provider: trace.generate.provider, model: trace.generate.model }
          : {}),
      },
    }
    cache.delete('plan:' + key)
    cache.set(key, { result, expires: clock() + 120000 })
    cache.set(cacheKey(selection), { result, expires: clock() + 120000 })
    // Validated results stay bounded at six; short-lived reusable plans have their own bound.
    for (const [isPlan, limit] of [
      [false, 6],
      [true, 4],
    ])
      for (const k of [...cache.keys()]
        .filter((k) => k.startsWith('plan:') === isPlan)
        .slice(0, -limit))
        cache.delete(k)
    return result
  } catch (raw) {
    if (raw instanceof PortalError && [400, 401, 403, 409].includes(raw.status)) throw raw
    const error = geminiError(raw)
    if (
      gemini.provider === 'openrouter' ||
      ['cohortAssessment', 'studentAdvice'].includes(plan?.answerIntent)
    ) {
      const notice =
        error.message +
        (plan?.answerIntent === 'studentAdvice'
          ? ' تعذر إعداد نصيحة مخصصة في هذه المحاولة؛ لم تُنشأ توصيات. يرجى إعادة السؤال بعد قليل.'
          : ' لم يُنشأ تقييم عام أو توصيات في هذه المحاولة. يرجى إعادة السؤال بعد قليل.')
      return {
        answer: notice,
        selection: previous,
        memoryQuestion: safeQuestion,
        sources: [],
        coverage: context?.coverage,
        generation: {
          requested: true,
          status: error.category || 'unavailable',
          retryAfterSeconds: error.retryAfter || 0,
          notice,
          ...(error.validationIssue ? { validationIssue: error.validationIssue } : {}),
        },
      }
    }
    // The existing deterministic renderer is an OUTAGE fallback only, never
    // presented as a successful Gemini answer. Re-query authorized current data.
    const fallbackSelection = previous
      ? {
          studentIds: (previous.people || []).map((p) => 'STU' + p.slice(1)),
          codes: previous.courses || [],
          sectionIds: [],
          intents: {},
          language: previous.language,
        }
      : null
    const fallback = retrieveContext(service.view(session), question, fallbackSelection)
    const notice =
      error.message +
      (fallback.context.facts.analysis
        ? ' تعذر إعداد التحليل المطلوب في هذه المحاولة.'
        : ' تعذر إعداد رد بالذكاء الاصطناعي في هذه المحاولة؛ التالي ملخص مباشر من السجلات المتاحة.')
    const safeFallback = fallback.context.facts.analysis
      ? 'لم يُنشأ التحليل المطلوب أو توصيات في هذه المحاولة. يرجى إعادة السؤال بعد قليل.'
      : renderAcademicAnswer(fallback.context, question)
    return {
      answer: notice + '\n\n' + safeFallback,
      selection: previous,
      memoryQuestion: safeQuestion,
      sources: fallback.context.sourceIds,
      generation: {
        requested: true,
        status: error.category || 'unavailable',
        retryAfterSeconds: error.retryAfter || 0,
        notice,
        ...(error.validationIssue ? { validationIssue: error.validationIssue } : {}),
      },
    }
  }
}
