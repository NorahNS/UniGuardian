import { courseNamesArabic } from './academic/display.js'
import { calculateScenario, gradePoints } from './gpa.js'

import { riyadhDate } from './academic/date.js'
export { riyadhDate }
const normalize = (s) => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي')

export function answerStudent(question, data, today = riyadhDate()) {
  const q = normalize(question)
  const ar = /[\u0600-\u06ff]/.test(q)
  const say = (a, e) => (ar ? a : e)
  const matched = data.courses.filter(
    (c) =>
      q.includes(c.code.toLowerCase()) ||
      q.includes(c.name.toLowerCase()) ||
      q.includes(normalize(courseNamesArabic[c.code] || c.name))
  )
  const codes = question.toUpperCase().match(/\b[A-Z]{2,5}\s?\d{3}\b/g) || []
  if (codes.some((code) => !data.courses.some((c) => c.code === code.replace(/\s/g, '')))) {
    return (
      say('رمز المقرر غير موجود. المقررات المسجلة: ', 'Unknown course. Recorded courses: ') +
      data.courses.map((c) => c.code).join(', ')
    )
  }
  const courses = matched.length ? matched : data.courses
  if (/what if|scenario|if i|لو |اذا |سيناريو|توقع/.test(q)) {
    const mentionedGrades = [
      ...question.toUpperCase().matchAll(/(?:^|[\s=])([ABCDF]\+?)(?=$|[\s?!،.,])/g),
    ]
    const grade = mentionedGrades.length === 1 ? mentionedGrades[0] : null
    if (
      !matched.length &&
      !/except|but|الا|باستثناء/.test(q) &&
      /all|كل|جميع/.test(q) &&
      grade &&
      Object.hasOwn(gradePoints, grade[1])
    ) {
      const r = calculateScenario(
        data,
        Object.fromEntries(data.courses.map((c) => [c.code, grade[1]]))
      )
      return say(
        `عند حصولك على ${grade[1]} في جميع المقررات (${r.hours} ساعة). الفصلي المتوقع: ${r.semesterGPA.toFixed(2)}/4؛ التراكمي المتوقع: ${r.cumulativeGPA.toFixed(2)}/4. الحساب: (${data.academic.completedQualityPoints} + ${r.qualityPoints}) ÷ (${data.academic.completedHours} + ${r.hours}). يفترض إضافة ساعات جديدة دون إعادة مقررات. النتيجة تقديرية بناءً على الدرجات المدخلة.`,
        `With ${grade[1]} in all courses (${r.hours} credits): estimated semester GPA ${r.semesterGPA.toFixed(2)}/4; projected cumulative GPA ${r.cumulativeGPA.toFixed(2)}/4. Formula: (${data.academic.completedQualityPoints} + ${r.qualityPoints}) / (${data.academic.completedHours} + ${r.hours}). Assumes new credits with no course repeats. This is an estimate based on the grades entered.`
      )
    }
    return say(
      'يمكن استخدام حاسبة المعدل المتوقع وتحديد تقدير كل مقرر، أو كتابة: لو حصلت على A في كل المقررات. لا يمكن استنتاج التقدير النهائي من النصفي وحده.',
      'Use the GPA calculator to select each course grade, or ask: What if I get A in all courses? Midterms alone cannot determine final grades.'
    )
  }
  const sections = []
  if (/attendance|absen|حضور|غياب|غيبت/.test(q))
    sections.push(
      courses
        .map((c) =>
          say(
            `${c.code}: حضور ${c.attendance.attended}/${c.attendance.total} (${((c.attendance.attended / c.attendance.total) * 100).toFixed(1)}٪)، غياب ${c.attendance.total - c.attendance.attended}.`,
            `${c.code}: attended ${c.attendance.attended}/${c.attendance.total} (${((c.attendance.attended / c.attendance.total) * 100).toFixed(1)}%); absent ${c.attendance.total - c.attendance.attended}.`
          )
        )
        .join('\n')
    )
  if (/assignment|deadline|due|واجب|واجبات|تسليم|موعد|مواعيد|مهام/.test(q)) {
    let tasks = courses.flatMap((c) => c.assignments.map((a) => ({ ...a, code: c.code })))
    if (/pending|معلق|متبقي/.test(q)) tasks = tasks.filter((a) => a.status === 'Pending')
    if (/upcoming|next|قادم|قادمة/.test(q))
      tasks = tasks.filter((a) => a.status === 'Pending' && a.dueDate >= today)
    tasks.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    sections.push(
      say(
        `تاريخ الرياض: ${today}. المواعيد مسجلة كتاريخ فقط دون وقت تسليم.\n`,
        `Riyadh date: ${today}. Deadlines are date-only; submission times are not recorded.\n`
      ) +
        (tasks
          .map((a) => {
            const state =
              a.status === 'Submitted'
                ? say('تم التسليم', 'Submitted')
                : a.dueDate < today
                  ? say('معلق — مضى تاريخ التسليم', 'Pending — past due date')
                  : a.dueDate === today
                    ? say('معلق — اليوم', 'Pending — due today')
                    : say('معلق', 'Pending')
            return `${a.code} · ${a.title} · ${a.dueDate} · ${state}`
          })
          .join('\n') || say('لا توجد واجبات مطابقة مسجلة.', 'No matching assignments recorded.'))
    )
  }
  const exams = /exam|test|اختبار|اختبارات|امتحان/.test(q)
  if (/grade|mark|score|درج|نتيج|نصفي|نصفية/.test(q) || exams)
    sections.push(
      courses
        .map(
          (c) =>
            `${c.code}: ${say('الاختبار النصفي', 'Midterm')} ${c.midterm.score}/${c.midterm.outOf}`
        )
        .join('\n') +
        '\n' +
        say(
          'الدرجات النهائية وأوزان التقييم غير مسجلة.',
          'Final grades and assessment weights are not recorded.'
        )
    )
  if (exams)
    sections.push(
      say(
        'جدول الاختبارات القادمة غير متوفر حاليًا؛ لا أستطيع تأكيد موعد اختبار.',
        'Upcoming exam dates are not recorded; I cannot confirm an exam date.'
      )
    )
  if (sections.length) return sections.join('\n\n')
  if (/gpa|معدل/.test(q))
    return say(
      `التراكمي المسجل: ${data.academic.cumulativeGPA.toFixed(2)}/4، الفصلي المسجل: ${data.academic.semesterGPA.toFixed(2)}/4. الساعات المجتازة: ${data.academic.completedHours}، نقاط الجودة: ${data.academic.completedQualityPoints}. يمكنك استخدام حاسبة المعدل المتوقع لاستكشاف أثر درجاتك القادمة.`,
      `Recorded cumulative GPA: ${data.academic.cumulativeGPA.toFixed(2)}/4; semester GPA: ${data.academic.semesterGPA.toFixed(2)}/4. Completed credits: ${data.academic.completedHours}; quality points: ${data.academic.completedQualityPoints}. Use the GPA calculator to explore how future grades could affect your GPA.`
    )
  if (/credit|hours|ساع|تخرج/.test(q))
    return say(
      `الساعات المجتازة ${data.academic.completedHours}، المتبقية ${data.academic.remainingHours}، الإجمالي ${data.academic.totalProgramHours}.`,
      `Completed: ${data.academic.completedHours}; remaining: ${data.academic.remainingHours}; total: ${data.academic.totalProgramHours} credits.`
    )
  if (/course|مقرر|مواد|مادة|instructor|دكتور|مدرس/.test(q) || matched.length)
    return courses
      .map(
        (c) =>
          `${c.code} · ${ar ? courseNamesArabic[c.code] : c.name} · ${c.credits} ${say('ساعات', 'credits')} · ${c.instructor}`
      )
      .join('\n')
  if (/profile|اسمي|بياناتي|تخصص|student|name/.test(q))
    return `${data.profile.name} · ${data.profile.studentId} · ${data.profile.major} · ${data.semester}`
  return say(
    'أستطيع المساعدة في المقررات والدرجات والواجبات والاختبارات والحضور والمواعيد والمعدل. أضيفي رمز المقرر مثل: حضور CS477. اذكري المقرر أو الموضوع الذي تودين الاستفسار عنه.',
    'I can help with courses, grades, assignments, exams, attendance, deadlines and GPA. Include a course code, e.g. attendance CS477. Which course or topic would you like help with?'
  )
}
