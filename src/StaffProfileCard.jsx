import { label } from './academic/labels.js'

export default function StaffProfileCard({ profile, role }) {
  const faculty = role === 'faculty'
  const fields = faculty
    ? [
        ['اللقب الأكاديمي', profile.academicTitle],
        ['القسم', profile.department],
        ['الكلية', profile.college],
      ]
    : [
        ['المسمى الوظيفي', profile.title],
        ['الإدارة', profile.department],
        ['المقر', label(profile.center)],
      ]
  return (
    <section className="student-profile sidebar-profile" aria-labelledby="staff-profile-name">
      <span className="profile-badge">{faculty ? 'الملف الأكاديمي' : 'الملف الوظيفي'}</span>
      <div className="student-avatar" role="img" aria-label={'الصورة الرمزية لـ ' + profile.name}>
        {profile.avatarInitials || <span aria-hidden="true">●</span>}
      </div>
      <h2 id="staff-profile-name" dir="auto">
        {profile.name}
      </h2>
      <p className="profile-id">
        <span>{faculty ? 'رقم عضو هيئة التدريس' : 'الرقم الوظيفي'}</span>
        <b dir="ltr">{faculty ? profile.facultyId : profile.employeeId}</b>
      </p>
      <dl>
        {fields.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value || 'غير متوفر'}</dd>
          </div>
        ))}
        <div className="profile-email">
          <dt>{faculty ? 'البريد الجامعي' : 'بريد العمل'}</dt>
          <dd>
            {profile.email ? (
              <a href={'mailto:' + profile.email} dir="ltr">
                {profile.email}
              </a>
            ) : (
              'غير متوفر'
            )}
          </dd>
        </div>
      </dl>
    </section>
  )
}
