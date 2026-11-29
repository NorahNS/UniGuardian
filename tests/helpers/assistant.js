// Deterministic fake used ONLY by tests/browser fixtures. Production uses Gemini.
export function fixtureGemini({ onPlan = () => {}, onGenerate = () => {}, select } = {}) {
  return {
    async plan(input) {
      onPlan(input)
      if (select) return select(input)
      const q = input.question.toLowerCase()
      let topics = /grade|mark|score|جبت|درج|نصفي|exam|اختبار/.test(q)
        ? ['grades']
        : /attendance|حضور|غياب|غيبات/.test(q)
          ? ['attendance']
          : /assignment|واجب|تسليم/.test(q)
            ? ['assignments']
            : /appointment|موعدي|مواعيد/.test(q)
              ? ['appointments']
              : /request|طلب|طلبات/.test(q)
                ? ['requests']
                : /notification|إشعار|اشعار/.test(q)
                  ? ['notifications']
                  : /risk|rank|متعثر|رتب|تدخل|تنصح|خطة|اقترح/.test(q)
                    ? ['risk']
                    : /gpa|معدل|all courses/.test(q)
                      ? ['profile']
                      : /student|طلاب/.test(q)
                        ? ['students']
                        : ['profile']
      if (input.catalog.role === 'student' && topics[0] === 'students') topics = ['profile']
      const courses = input.catalog.courses
        .filter((c) => q.includes(c.code.toLowerCase()))
        .map((c) => c.code)
      const scenario =
        /all courses|كل المقررات/.test(q) && /\bA\b/i.test(q)
          ? input.catalog.courses.map((c) => ({ course: c.code, grade: 'A' }))
          : []
      return {
        topics,
        courses,
        people: input.question.match(/\bP\d{3}\b/g) || [],
        reuseSelection: /them|those|هم|منهم|هذول/.test(q),
        status: /pending|معلق/.test(q) ? 'pending' : 'all',
        offset: 0,
        scenario,
      }
    },
    async generate(input) {
      onGenerate(input)
      const { context } = input
      const relevant = context.records.filter(
        (r) => !['summary', 'methodology', 'coverage'].includes(r.topic)
      )
      const records = context.responseRequirements?.coverEveryPerson
        ? relevant
        : relevant.slice(0, 6)
      return {
        message: '',
        missingInformation: /final|نهائي/.test(input.question)
          ? 'الدرجات النهائية ومواعيد الاختبارات غير مسجلة.'
          : '',
        recommendations: [],
        observations: records.map((r) => ({
          text:
            r.topic === 'grades'
              ? `حسب السجلات ${r.courseId}: ${r.score}/${r.outOf}`
              : r.topic === 'gpa'
                ? `Estimated cumulative GPA ${r.cumulativeGPA}/4`
                : r.topic === 'profile'
                  ? `حسب السجلات ${r.title || r.academicTitle || 'SELF'}`
                  : r.topic === 'attendance'
                    ? `حسب السجلات ${r.person}: ${r.attended}/${r.total}`
                    : `حسب السجلات ${r.person || r.topic}`,
          sourceIds: [r.sourceId],
        })),
      }
    },
  }
}
