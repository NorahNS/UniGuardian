// Prototype mapping, explicitly shown to users; not an institutional grading policy.
export const gradePoints = { A: 4, 'B+': 3.5, B: 3, 'C+': 2.5, C: 2, 'D+': 1.5, D: 1, F: 0 }

export function calculateScenario(data, grades) {
  const { completedHours, completedQualityPoints, gpaScale } = data.academic
  if (
    gpaScale !== 4 ||
    !Number.isFinite(completedHours) ||
    completedHours < 0 ||
    !Number.isFinite(completedQualityPoints) ||
    completedQualityPoints < 0 ||
    completedQualityPoints > completedHours * 4
  )
    throw new Error('Invalid academic baseline')
  if (!data.courses.length) throw new Error('No courses')
  let hours = 0
  let qualityPoints = 0
  for (const course of data.courses) {
    const grade = grades[course.code]
    if (
      !Object.hasOwn(gradePoints, grade) ||
      !Number.isFinite(course.credits) ||
      course.credits <= 0
    ) {
      throw new Error('Select a valid grade for every course')
    }
    hours += course.credits
    qualityPoints += course.credits * gradePoints[grade]
  }
  return {
    hours,
    qualityPoints,
    semesterGPA: qualityPoints / hours,
    cumulativeGPA: (completedQualityPoints + qualityPoints) / (completedHours + hours),
  }
}
