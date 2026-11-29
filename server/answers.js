import { label } from '../src/academic/labels.js'
import { languageOf, isRecommendationQuestion } from './language.js'

const fieldLabels = {
  name: 'الاسم',
  studentId: 'الرقم الجامعي',
  major: 'التخصص',
  academicStatus: 'الحالة الأكاديمية',
  learningCenter: 'المركز',
  facultyId: 'رقم عضو هيئة التدريس',
  employeeId: 'الرقم الوظيفي',
  academicTitle: 'اللقب الأكاديمي',
  title: 'المسمى الوظيفي',
  department: 'القسم / الإدارة',
  college: 'الكلية',
  center: 'المقر',
  email: 'البريد',
}
const recordName = (row) =>
  [row.studentName, row.universityId || row.studentId, row.course].filter(Boolean).join(' · ')
export function renderAcademicAnswer(
  context,
  question,
  { recommendationIds = null, generation = null } = {}
) {
  const ar = languageOf(question) === 'ar',
    say = (a, e) => (ar ? a : e)
  const facts = context.facts,
    blocks = []
  if (facts.analysis) {
    const a = facts.analysis,
      lang = ar ? 'ar' : 'en'
    blocks.push(say('السجلات ومؤشرات المتابعة:', 'Records and follow-up indicators:'))
    blocks.push(ar ? a.policy.descriptionAr : a.policy.descriptionEn)
    blocks.push(
      say(
        'الأولوية إرشادية: 3 نقاط لكل مؤشر حضور أو نصفي أو إنذار/معدل منخفض، ونقطتان لكل مهمة متأخرة، ونقطة لكل طلب قديم أو موعد يحتاج تحققًا. التعادل يُرتّب بالرقم الجامعي.',
        'Advisory priority: 3 points per attendance, midterm or probation/low-GPA indicator, 2 per overdue task, and 1 per aged request or appointment requiring verification. Ties use university ID.'
      )
    )
    if (a.reusedCohort)
      blocks.push(
        say(
          'هذا الترتيب للمجموعة المحددة سابقًا فقط، مع إعادة التحقق من سجلاتها الحالية.',
          'This ranking covers only the previously identified group, using its current authorized records.'
        )
      )
    if (!a.students.length)
      blocks.push(
        say(
          'لا تظهر مؤشرات المتابعة المحددة في السجلات المتاحة لهذه المجموعة. لا يعني ذلك ضمان الأداء أو توفر جميع المعلومات.',
          'No configured follow-up indicators appear in the available records for this group. This does not guarantee performance or imply complete information.'
        )
      )
    for (const s of a.students) {
      blocks.push(
        s.rank +
          '. ' +
          s.name +
          ' (' +
          s.universityId +
          ') — ' +
          say('مؤشر الأولوية: ', 'Priority indicator: ') +
          s.priorityScore
      )
      blocks.push(
        s.evidence.length
          ? s.evidence.map((e) => '• ' + e[lang]).join('\n')
          : say(
              'لا تظهر مؤشرات المتابعة السابقة حاليًا.',
              'The prior indicators do not currently appear.'
            )
      )
    }
    if (a.total > a.students.length)
      blocks.push(
        say(
          'عرض ' + a.students.length + ' من ' + a.total + '؛ يمكنك طلب بقية المجموعة.',
          'Showing ' + a.students.length + ' of ' + a.total + '; ask for the remaining group.'
        )
      )
    if (isRecommendationQuestion(question)) {
      if (generation?.notice) blocks.push(generation.notice)
      blocks.push(
        generation?.status === 'success' || generation?.status === 'cached'
          ? say(
              'توصيات المساعد المقترحة، استنادًا إلى الأدلة أعلاه (للمراجعة قبل التطبيق):',
              'AI-assisted recommendations selected from the evidence above (review before applying):'
            )
          : say(
              'خطوات إرشادية مقترحة من الأدلة أعلاه، وليست إجراءات منفذة:',
              'Evidence-based advisory suggestions, not completed actions:'
            )
      )
      const order = recommendationIds || a.recommendations.map((r) => r.id)
      const recommendations = order
        .map((id) => a.recommendations.find((r) => r.id === id))
        .filter(Boolean)
      for (const r of recommendations) blocks.push('• ' + r.name + ': ' + r[lang])
      if (!recommendations.length)
        blocks.push(
          say(
            'لا توجد مؤشرات كافية لتخصيص تدخل. يمكن تحديد الطالب أو المقرر والهدف المطلوب أولًا.',
            'There is insufficient evidence for a personalized intervention. Specify the student/course and the intended goal first.'
          )
        )
    }
    return blocks.join('\n\n')
  }
  blocks.push(
    say('حسب السجلات الأكاديمية المتاحة:', 'According to the available academic records:')
  )
  for (const [kind, group] of Object.entries(facts)) {
    if (kind === 'help') {
      blocks.push(
        say(
          'كيف أقدر أساعدك؟ يمكنك تحديد المقرر أو الطالب والسؤال عن الدرجات والحضور والواجبات والطلبات والمواعيد. ويمكنني تحليل مؤشرات المتابعة ضمن صلاحيات حسابك.',
          'How can I help? Specify a course or student and ask about grades, attendance, assignments, requests or appointments. I can also analyze follow-up indicators within your permissions.'
        )
      )
      continue
    }
    if (kind === 'missing') {
      blocks.push(
        say(
          'مواعيد الاختبارات القادمة والدرجات النهائية وأوزان التقييم غير مسجلة؛ لا يمكن تأكيدها أو استنتاجها.',
          'Future exam dates, final grades and assessment weights are not recorded and cannot be confirmed or inferred.'
        )
      )
      continue
    }
    if (kind === 'profile') {
      blocks.push(
        Object.entries(group)
          .map(
            ([key, value]) =>
              (ar ? fieldLabels[key] || key : key) + ': ' + (ar ? label(value) : value)
          )
          .join('\n')
      )
      continue
    }
    const rows = group.records || []
    if (!rows.length) {
      blocks.push(
        say(
          'لا توجد سجلات مطابقة لـ ' +
            ({
              assignments: 'الواجبات',
              grades: 'الدرجات',
              attendance: 'الحضور',
              requests: 'الطلبات',
              appointments: 'المواعيد',
              notifications: 'الإشعارات',
              submissions: 'التسليمات',
              students: 'الطلاب',
              courses: 'المقررات',
              sections: 'الشعب',
            }[kind] || kind) +
            '.',
          'No matching ' + kind + ' records.'
        )
      )
      continue
    }
    if (kind === 'grades')
      blocks.push(
        rows
          .map((row) => {
            const g = row.midterm || row
            return (
              (recordName(row) || row.course || row.id) +
              ': ' +
              say(
                g.kind === 'assignment' ? 'الواجب' : 'النصفي',
                g.kind === 'assignment' ? 'Assignment' : 'Midterm'
              ) +
              ' ' +
              g.score +
              '/' +
              g.outOf +
              (g.percentage !== undefined ? ' (' + g.percentage + (ar ? '٪' : '%') + ')' : '') +
              (row.gradedAssignments?.length
                ? '\n' +
                  row.gradedAssignments
                    .map((a) => a.title + ': ' + a.score + '/' + a.outOf)
                    .join('\n')
                : '')
            )
          })
          .join('\n')
      )
    if (kind === 'attendance')
      blocks.push(
        rows
          .map(
            (row) =>
              (recordName(row) || row.course) +
              ': ' +
              say('حضور ', 'Attended ') +
              row.attended +
              '/' +
              row.total +
              ' (' +
              row.percentage +
              (ar ? '٪' : '%') +
              ')' +
              say('، غياب ', '; absent ') +
              row.absent
          )
          .join('\n')
      )
    if (kind === 'assignments') {
      blocks.push(
        say('تاريخ الرياض: ', 'Riyadh date: ') +
          context.dateInRiyadh +
          say(
            '؛ المواعيد بالتاريخ فقط، ولا تتوفر أوقات تسليم.',
            '; deadlines are date-only; submission times are unavailable.'
          )
      )
      const state = {
        submitted: 'تم التسليم',
        pastDue: 'معلق — مضى تاريخ التسليم',
        today: 'معلق — اليوم',
        upcoming: 'معلق',
      }
      blocks.push(
        rows
          .map(
            (row) =>
              row.course +
              ' · ' +
              row.title +
              ' · ' +
              row.dueDate +
              ' · ' +
              (ar ? state[row.deadlineState] : row.deadlineState)
          )
          .join('\n')
      )
    }
    if (kind === 'requests')
      blocks.push(
        rows
          .map(
            (row) =>
              row.id +
              ' · ' +
              row.title +
              ' · ' +
              (row.studentName || '') +
              ' · ' +
              (ar ? label(row.status) : row.status) +
              (row.decisionNote ? ' · ' + row.decisionNote : '')
          )
          .join('\n')
      )
    if (kind === 'appointments')
      blocks.push(
        rows
          .map(
            (row) =>
              row.date +
              ' ' +
              row.time +
              ' · ' +
              (row.studentName || '') +
              ' · ' +
              row.subject +
              ' · ' +
              (ar ? label(row.status) : row.status)
          )
          .join('\n')
      )
    if (kind === 'notifications') blocks.push(rows.map((row) => row.text).join('\n'))
    if (kind === 'courses')
      blocks.push(
        rows
          .map(
            (row) =>
              row.code +
              ' · ' +
              row.name +
              ' · ' +
              row.credits +
              say(' ساعات', ' credits') +
              ' · ' +
              row.instructor
          )
          .join('\n')
      )
    if (kind === 'sections')
      blocks.push(
        rows
          .map(
            (row) =>
              row.courseId +
              ' · ' +
              row.name +
              ' · ' +
              row.day +
              ' ' +
              row.start +
              '–' +
              row.end +
              ' · ' +
              row.room +
              ' · ' +
              row.studentCount +
              say(' طالبًا', ' students')
          )
          .join('\n')
      )
    if (kind === 'students')
      blocks.push(
        rows
          .map(
            (row) =>
              (row.name || '') +
              ' · ' +
              row.studentId +
              ' · ' +
              (ar ? label(row.academicStatus) : row.academicStatus) +
              (row.cumulativeGPA !== undefined ? ' · ' + row.cumulativeGPA.toFixed(2) + '/4' : '')
          )
          .join('\n')
      )
    if (kind === 'submissions')
      blocks.push(
        rows
          .map(
            (row) =>
              recordName(row) +
              ' · ' +
              row.title +
              ' · ' +
              row.dueDate +
              ' · ' +
              (row.submittedAt
                ? say('تم التسليم', 'Submitted')
                : say('لم يُسلّم', 'Not submitted')) +
              (row.score !== null ? ' · ' + row.score + '/' + row.outOf : '')
          )
          .join('\n')
      )
    if (group.truncated)
      blocks.push(
        say(
          'عُرض ' +
            rows.length +
            ' من ' +
            group.total +
            ' سجلًا. حدد الطالب أو المقرر لتضييق النتائج.',
          'Showing ' +
            rows.length +
            ' of ' +
            group.total +
            ' records. Specify a student or course to narrow the result.'
        )
      )
  }
  return blocks.join('\n\n')
}
