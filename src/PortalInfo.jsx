import './PortalInfo.css'

export default function PortalInfo({ branded = true }) {
  return (
    <details className="portal-info">
      <summary>{branded ? 'عن UniGuardian AI' : 'عن البوابة'}</summary>
      <p>
        {branded ? 'UniGuardian AI' : 'هذه البوابة'} مشروع تخرج يستخدم بيانات أكاديمية افتراضية،
        وغير مرتبط رسميًا بخدمات الجامعة. نتائج حاسبة المعدل تقديرية بناءً على الدرجات المدخلة، ولا
        تُعد سجلًا أكاديميًا رسميًا.
      </p>
    </details>
  )
}
