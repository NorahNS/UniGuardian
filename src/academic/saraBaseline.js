export const saraBaseline = {
  profile: {
    name: 'Sara Ahmed Alharbi',
    studentId: 'S2300147',
    major: 'Information Technology',
    entryYear: 2023,
    academicStatus: 'Active',
    studyType: 'Regular',
    learningCenter: 'Dammam',
  },

  academic: {
    cumulativeGPA: 3.45,
    semesterGPA: 3.7,
    gpaScale: 4,
    completedHours: 60,
    remainingHours: 60,
    totalProgramHours: 120,
    completedQualityPoints: 207,
  },

  semester: 'Fall 2026',

  courses: [
    {
      code: 'STAT101',
      name: 'Statistics',
      credits: 3,
      instructor: 'Dr. Amal Hassan',
      midterm: { score: 22, outOf: 30 },
      assignments: [
        {
          title: 'Assignment 2',
          dueDate: '2026-11-02',
          status: 'Pending',
        },
      ],
      attendance: { attended: 11, total: 12 },
    },
    {
      code: 'ENG103',
      name: 'Technical Writing',
      credits: 3,
      instructor: 'Dr. Mona Khalid',
      midterm: { score: 27, outOf: 30 },
      assignments: [
        {
          title: 'Technical Memo',
          dueDate: '2026-10-29',
          status: 'Submitted',
        },
      ],
      attendance: { attended: 12, total: 12 },
    },
    {
      code: 'CS477',
      name: 'Compiler Design',
      credits: 3,
      instructor: 'Dr. Faisal Omar',
      midterm: { score: 24, outOf: 30 },
      assignments: [
        {
          title: 'Compiler Assignment',
          dueDate: '2026-11-05',
          status: 'Pending',
        },
      ],
      attendance: { attended: 10, total: 12 },
    },
    {
      code: 'IT404',
      name: 'Database Management',
      credits: 3,
      instructor: 'Dr. Reem Ali',
      midterm: { score: 28, outOf: 30 },
      assignments: [
        {
          title: 'SQL Project',
          dueDate: '2026-11-08',
          status: 'Pending',
        },
      ],
      attendance: { attended: 12, total: 12 },
    },
    {
      code: 'IT407',
      name: 'Information Security',
      credits: 3,
      instructor: 'Dr. Huda Salem',
      midterm: { score: 26, outOf: 30 },
      assignments: [
        {
          title: 'Security Case Study',
          dueDate: '2026-11-10',
          status: 'Pending',
        },
      ],
      attendance: { attended: 11, total: 12 },
    },
  ],
}

export { academicTransactions, courseNamesArabic, profileLabels } from './display.js'
