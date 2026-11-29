export function normalizeQuestion(text) {
  return String(text)
    .normalize('NFKC')
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 1776))
    .replace(/[\u064b-\u065f\u0670\u0640\u200b-\u200f]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b([a-z]{2,5})\s+(\d{3})\b/g, '$1$2')
    .replace(/\bs\s+(\d{7,9})\b/g, 's$1')
}
export function languageOf(text, fallback = 'ar') {
  if (/[\u0600-\u06ff]/.test(text)) return 'ar'
  return /[a-z]/i.test(text.replace(/\b(?:[a-z]{2,5}\d{3}|s\d{7,9})\b/gi, '')) ? 'en' : fallback
}
export const isAnalysisQuestion = (q) =>
  /at.?risk|struggl|risk|priorit|interven|recommend|rank|support plan|needs? follow.?up|متعثر|تعثر|خطر|معرض|ضعيف|ضعاف|رتب|ترتيب|اولوي|تدخل|توصي|اقترح|مقترح|نساعد|اساعد|ندعم|تنصح|نصيح|احتياج|يحتاج.*متابع[ةه]|يحتاج.*دعم|بحاج[ةه].*متابع[ةه]|خطه دعم|خطة دعم|خطة متابعه|خطة متابعة/.test(
    normalizeQuestion(q)
  )
export const isRecommendationQuestion = (q) =>
  /recommend|interven|support plan|what should|suggest|تدخل|توصي|اقترح|مقترح|نساعد|اساعد|ندعم|تنصح|نصيح|وش اسوي|ايش اسوي|خطة|خطه/.test(
    normalizeQuestion(q)
  )
export const isCohortFollowup = (q) =>
  /rank|priorit|those|them|previous|رتب|هذول|هؤلاء|هذولا|السابق|ذكرت|قلت|لهم|لهن|بينهم|عليهم|لكل واحد|لكل طالب|لكل طالبة|حسب الاولوي|بقي[ةه]|الباقي|remaining|next|more/.test(
    normalizeQuestion(q)
  )

export const courseAliases = {
  STAT101: ['الاحصاء', 'احصاء'],
  ENG103: ['الكتابة التقنية', 'الكتابه التقنيه', 'كتابة تقنية'],
  CS477: ['تصميم المترجمات', 'المترجمات'],
  IT404: ['ادارة قواعد البيانات', 'قواعد البيانات', 'قواعد بيانات'],
  IT407: ['امن المعلومات', 'امن معلومات'],
  CS201: ['البرمجة', 'برمجه', 'برمجة'],
}
export function requestedCourseCodes(question) {
  const q = normalizeQuestion(question)
  return Object.entries(courseAliases)
    .filter(
      ([code, aliases]) =>
        q.includes(code.toLowerCase()) ||
        aliases.some((alias) => q.includes(normalizeQuestion(alias)))
    )
    .map(([code]) => code)
}
export function mentionsStudent(question, student) {
  const q = normalizeQuestion(question),
    name = normalizeQuestion(student.profile.name)
  const first = name
    .replace(/^dr\.\s*/, '')
    .split(' ')[0]
    .replace(/ة/g, 'ه')
  const words = q.replace(/ة/g, 'ه').split(/[^\p{L}\p{N}]+/u)
  return (
    q.includes(student.profile.studentId.toLowerCase()) ||
    q.includes(name) ||
    words.includes(first) ||
    (student.profile.name.startsWith('Sara') &&
      words.some((w) => ['ساره', 'سارة', 'sara'].includes(w))) ||
    words.includes(student.id.toLowerCase())
  )
}
