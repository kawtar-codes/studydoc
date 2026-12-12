import './AuthLayout.css'

// Shared frame of the login and register pages
export default function AuthLayout({ title, children }) {
  return (
    <div className="auth-page">
      <div className="auth-intro">
        <p className="auth-wordmark">StudyDoc</p>
        <p className="auth-pitch">
          Vos cours en PDF, des réponses sourcées page par page, vos notes et
          vos fiches de révision au même endroit.
        </p>
      </div>
      <div className="auth-card">
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  )
}
