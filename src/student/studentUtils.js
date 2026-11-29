// Pure helpers for the student service pages. No data lives here; everything comes from the view.
export const dayOrder = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']

const minutes = (time) => {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}
export const sessionsOverlap = (a, b) =>
  a.day === b.day && minutes(a.start) < minutes(b.end) && minutes(b.start) < minutes(a.end)

export const percent = (part, whole) => (whole > 0 ? Math.round((part * 1000) / whole) / 10 : null)

// Assignment status is derived from recorded submission state and the due date only.
export function assignmentState(assignment, today) {
  if (assignment.status === 'Submitted') return 'submitted'
  if (assignment.dueDate < today) return 'overdue'
  if (assignment.dueDate === today) return 'dueToday'
  return 'upcoming'
}
export const stateLabels = {
  submitted: 'تم التسليم',
  overdue: 'متأخر',
  dueToday: 'يستحق اليوم',
  upcoming: 'قادم',
}

export const weekday = (isoDate) =>
  new Date(isoDate + 'T00:00:00Z').toLocaleDateString('ar-SA', { weekday: 'long', timeZone: 'UTC' })
