import { saraBaseline } from './saraBaseline.js'

const pad = (n) => String(n).padStart(3, '0')
export function createAcademicSeed() {
  const names = [
    'Sara Ahmed Alharbi',
    'نورة العتيبي',
    'عبدالله القحطاني',
    'ريم الدوسري',
    'محمد الغامدي',
    'هند الزهراني',
    'خالد الشمري',
    'لينا الحربي',
    'عمر المطيري',
    'جود السبيعي',
    'فهد العنزي',
    'دانة الشهري',
    'يوسف المالكي',
    'أمل القرني',
    'فيصل العمري',
    'شهد العبدالله',
    'راشد الدوسري',
    'روان السالم',
    'ماجد الحربي',
    'لمى الناصر',
    'سلطان العتيبي',
    'غادة الغامدي',
    'سعد القحطاني',
    'منال الزهراني',
    'تركي الشمري',
    'أروى المطيري',
    'زياد السبيعي',
    'دلال العنزي',
    'بدر الشهري',
    'عبير المالكي',
  ]
  const faculty = [
    {
      id: 'FAC001',
      userId: 'USR031',
      facultyId: 'f1001',
      name: 'Dr. Amal Hassan',
      avatarInitials: 'AH',
      academicTitle: 'أستاذة مساعدة',
      department: 'الحوسبة والمعلوماتية',
      college: 'كلية الحوسبة والمعلوماتية',
      email: 'f1001@faculty.uniguardian.local',
    },
    {
      id: 'FAC002',
      userId: 'USR032',
      facultyId: 'f1002',
      name: 'Dr. Mona Khalid',
      avatarInitials: 'MK',
      academicTitle: 'أستاذة مساعدة',
      department: 'المهارات المشتركة',
      college: 'كلية العلوم والدراسات النظرية',
      email: 'f1002@faculty.uniguardian.local',
    },
    {
      id: 'FAC003',
      userId: 'USR033',
      facultyId: 'f1003',
      name: 'Dr. Faisal Omar',
      avatarInitials: 'FO',
      academicTitle: 'أستاذ مساعد',
      department: 'الحوسبة والمعلوماتية',
      college: 'كلية الحوسبة والمعلوماتية',
      email: 'f1003@faculty.uniguardian.local',
    },
  ]
  const employees = [
    {
      id: 'EMP001',
      userId: 'USR034',
      employeeId: 'emp2001',
      name: 'أسماء الشمري',
      avatarInitials: 'أش',
      center: 'Dammam',
      title: 'أخصائية شؤون الطلاب',
      department: 'عمادة شؤون الطلاب',
      email: 'emp2001@staff.uniguardian.local',
    },
    {
      id: 'EMP002',
      userId: 'USR035',
      employeeId: 'emp2002',
      name: 'أحمد القحطاني',
      avatarInitials: 'أق',
      center: 'Riyadh',
      title: 'أخصائي شؤون الطلاب',
      department: 'عمادة شؤون الطلاب',
      email: 'emp2002@staff.uniguardian.local',
    },
  ]
  const students = names.map((name, i) => ({
    id: 'STU' + pad(i + 1),
    userId: 'USR' + pad(i + 1),
    profile:
      i === 0
        ? structuredClone(saraBaseline.profile)
        : {
            name,
            studentId: 'S' + String(2600000 + i + 1),
            major: 'Information Technology',
            entryYear: 2023,
            academicStatus: i % 9 === 0 ? 'Probation' : 'Active',
            studyType: 'Regular',
            learningCenter: i < 15 ? 'Dammam' : 'Riyadh',
          },
    academic:
      i === 0
        ? structuredClone(saraBaseline.academic)
        : {
            cumulativeGPA: (150 + ((i * 7) % 85)) / 60,
            semesterGPA: 2.5 + (i % 7) * 0.2,
            gpaScale: 4,
            completedHours: 60,
            remainingHours: 60,
            totalProgramHours: 120,
            completedQualityPoints: 150 + ((i * 7) % 85),
          },
  }))
  const users = [
    ...students.map((s, i) => ({
      id: s.userId,
      login: s.profile.studentId.toLowerCase(),
      role: 'student',
      entityId: s.id,
      password: i === 0 ? 'Demo@1234' : 'Student@2026',
      aliases: i === 0 ? ['student.demo'] : [],
    })),
    ...faculty.map((f, i) => ({
      id: f.userId,
      login: 'f' + (1001 + i),
      role: 'faculty',
      entityId: f.id,
      password: 'Faculty@2026',
      aliases: [],
    })),
    ...employees.map((e, i) => ({
      id: e.userId,
      login: 'emp' + (2001 + i),
      role: 'affairs',
      entityId: e.id,
      password: 'Affairs@2026',
      aliases: [],
    })),
  ]
  const courses = [
    ...saraBaseline.courses.map((c) => ({
      id: c.code,
      code: c.code,
      name: c.name,
      credits: c.credits,
    })),
    { id: 'CS201', code: 'CS201', name: 'Programming I', credits: 3 },
  ]
  const slots = [
    ['الأحد', '09:00', '10:00'],
    ['الأحد', '10:00', '11:00'],
    ['الأحد', '11:00', '12:00'],
    ['الاثنين', '09:00', '10:00'],
    ['الاثنين', '10:00', '11:00'],
    ['الاثنين', '11:00', '12:00'],
    ['الثلاثاء', '09:00', '10:00'],
    ['الثلاثاء', '10:00', '11:00'],
  ]
  const sections = [
    'STAT101',
    'ENG103',
    'CS477',
    'IT404',
    'IT407',
    'CS201',
    'STAT101',
    'ENG103',
  ].map((courseId, i) => ({
    id: 'SEC' + pad(i + 1),
    courseId,
    facultyId: faculty[i % 3].id,
    name: i > 5 ? 'B' : 'A',
    semester: 'Fall 2026',
    day: slots[i][0],
    start: slots[i][1],
    end: slots[i][2],
    room: 'C-' + (201 + i),
  }))
  const enrollments = []
  students.forEach((s, i) => {
    const selected =
      i === 0
        ? sections.slice(0, 5)
        : [sections[i % 8], sections[(i + 2) % 8], sections[(i + 4) % 8]].filter(
            (section, index, list) =>
              list.findIndex((x) => x.courseId === section.courseId) === index
          )
    selected.forEach((section) =>
      enrollments.push({
        id: 'ENR' + pad(enrollments.length + 1),
        studentId: s.id,
        sectionId: section.id,
        // Preserve Sara's original recorded instructors independently of current section staffing.
        recordedInstructor:
          i === 0 ? saraBaseline.courses.find((c) => c.code === section.courseId).instructor : null,
      })
    )
  })
  const assignments = sections.map((s, i) => {
    const original = i < 5 ? saraBaseline.courses[i].assignments[0] : null
    return {
      id: 'ASN' + pad(i + 1),
      sectionId: s.id,
      title:
        original?.title || ['Programming Lab', 'Statistics Worksheet', 'Writing Portfolio'][i - 5],
      dueDate: original?.dueDate || ['2026-11-12', '2026-11-14', '2026-11-16'][i - 5],
      outOf: 20,
    }
  })
  const grades = [],
    attendance = [],
    submissions = []
  enrollments.forEach((enr, i) => {
    const section = sections.find((s) => s.id === enr.sectionId)
    const original =
      enr.studentId === 'STU001'
        ? saraBaseline.courses.find((c) => c.code === section.courseId)
        : null
    grades.push({
      id: 'GRD' + pad(grades.length + 1),
      enrollmentId: enr.id,
      kind: 'midterm',
      submissionId: null,
      score: original?.midterm.score ?? 16 + (i % 15),
      outOf: 30,
    })
    attendance.push({
      id: 'ATT' + pad(i + 1),
      enrollmentId: enr.id,
      attended: original?.attendance.attended ?? 8 + (i % 5),
      total: 12,
    })
    const assignment = assignments.find((a) => a.sectionId === enr.sectionId)
    const submitted = original ? original.assignments[0].status === 'Submitted' : i % 4 !== 0
    const sub = {
      id: 'SUB' + pad(i + 1),
      assignmentId: assignment.id,
      enrollmentId: enr.id,
      submittedAt: submitted ? '2026-10-28T10:00:00+03:00' : null,
    }
    submissions.push(sub)
    if (submitted && !original && i % 3 === 0)
      grades.push({
        id: 'GRD' + pad(grades.length + 1),
        enrollmentId: enr.id,
        kind: 'assignment',
        submissionId: sub.id,
        score: 12 + (i % 9),
        outOf: 20,
      })
  })
  const requests = students.slice(0, 24).map((s, i) => ({
    id: 'REQ' + pad(i + 1),
    studentId: s.id,
    sectionId: i % 3 === 2 ? null : enrollments.find((e) => e.studentId === s.id).sectionId,
    kind: ['excuse', 'gradeReview', 'enrollment'][i % 3],
    status: i % 5 === 0 ? 'approved' : i % 7 === 0 ? 'rejected' : 'pending',
    title: ['مراجعة عذر غياب', 'مراجعة درجة الاختبار النصفي', 'طلب إرشاد تسجيل'][i % 3],
    description: [
      'أرجو مراجعة عذر الغياب للمحاضرة السابقة.',
      'أرجو التحقق من رصد الدرجة.',
      'أحتاج إلى مساعدة في اختيار مقررات الفصل القادم.',
    ][i % 3],
    createdAt: '2026-10-' + String(15 + (i % 15)).padStart(2, '0') + 'T09:00:00+03:00',
    decidedBy: i % 5 === 0 || i % 7 === 0 ? employees[i < 15 ? 0 : 1].userId : null,
    decidedAt: i % 5 === 0 || i % 7 === 0 ? '2026-11-01T10:00:00+03:00' : null,
    decisionNote: i % 7 === 0 && i % 5 !== 0 ? 'يرجى استكمال المستندات.' : '',
    adminNote: 'متابعة داخلية مع شؤون الطلاب.',
  }))
  const appointments = students
    .filter((_, i) => i % 3 === 0)
    .map((s, i) => ({
      id: 'APT' + pad(i + 1),
      studentId: s.id,
      employeeId: employees[students.indexOf(s) < 15 ? 0 : 1].id,
      date: '2026-11-' + String(3 + Math.floor(i / 3)).padStart(2, '0'),
      time: ['09:00', '10:00', '11:00'][i % 3],
      subject: 'إرشاد أكاديمي ومتابعة التسجيل',
      status: 'scheduled',
    }))
  const notifications = users.map((u, i) => ({
    id: 'NOT' + pad(i + 1),
    userId: u.id,
    text:
      u.role === 'faculty'
        ? 'يرجى متابعة التسليمات التي تنتظر التقييم.'
        : u.role === 'affairs'
          ? 'لديك طلبات طلابية بانتظار المراجعة.'
          : 'يمكنك متابعة المواعيد والطلبات من مساعدك الأكاديمي.',
    createdAt: '2026-11-01T08:00:00+03:00',
    read: false,
  }))
  const audit = requests
    .filter((r) => r.decidedBy)
    .map((r, i) => ({
      id: 'AUD' + pad(i + 1),
      actorUserId: r.decidedBy,
      studentId: r.studentId,
      sectionId: r.sectionId,
      targetType: 'request',
      targetId: r.id,
      action: 'request.' + r.status,
      description: r.title,
      createdAt: r.decidedAt,
    }))
  return {
    version: 2,
    semester: 'Fall 2026',
    users,
    students,
    faculty,
    employees,
    courses,
    sections,
    enrollments,
    assignments,
    submissions,
    grades,
    attendance,
    requests,
    appointments,
    notifications,
    audit,
  }
}
