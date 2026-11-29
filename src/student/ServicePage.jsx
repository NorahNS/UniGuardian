import './StudentPages.css'

// Shared frame for the internal service pages: breadcrumb, title and the honesty notice.
export default function ServicePage({ title, onBack, children }) {
  return (
    <section className="sp-page" aria-labelledby="sp-title">
      <nav className="sp-crumbs" aria-label="مسار التنقل">
        <button type="button" onClick={onBack}>
          → الصفحة الرئيسية
        </button>
        <span aria-hidden="true">/</span>
        <span>{title}</span>
      </nav>
      <h2 id="sp-title">{title}</h2>
      <p className="sp-simulation" role="note">
        نموذج محاكاة داخلي لمشروع التخرج، يعرض بيانات قاعدة بيانات المشروع الافتراضية. هذه الصفحة
        غير مرتبطة بأي نظام جامعي رسمي.
      </p>
      {children}
    </section>
  )
}

export function Stat({ label, value, note }) {
  return (
    <div className="sp-stat">
      <span>{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </div>
  )
}

export function Table({ headings, children, caption }) {
  return (
    <div className="sp-table-scroll">
      <table>
        {caption && <caption className="visually-hidden">{caption}</caption>}
        <thead>
          <tr>
            {headings.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export const Unavailable = ({ children }) => (
  <p className="sp-unavailable" role="note">
    {children}
  </p>
)
