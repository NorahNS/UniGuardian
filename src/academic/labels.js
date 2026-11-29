export const labels = {
  Active: 'فعال',
  Probation: 'إنذار أكاديمي',
  OnLeave: 'إجازة دراسية',
  Dammam: 'الدمام',
  Riyadh: 'الرياض',
  pending: 'قيد المراجعة',
  approved: 'مقبول',
  rejected: 'مرفوض',
  scheduled: 'مجدول',
  completed: 'مكتمل',
  cancelled: 'ملغى',
  midterm: 'نصفي',
  assignment: 'واجب',
  excuse: 'عذر غياب',
  gradeReview: 'مراجعة درجة',
  enrollment: 'إرشاد تسجيل',
}
export const label = (value) => labels[value] || value
