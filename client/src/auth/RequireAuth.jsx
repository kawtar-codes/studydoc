import { Navigate, useLocation } from 'react-router'
import { useAuth } from './useAuth.js'

// Route guard: renders its children only for a logged-in student.
// Express checks the session on every request anyway; this only spares
// the student a page full of "Connectez-vous" errors.
export default function RequireAuth({ children }) {
  const { user, checkError, retryCheck } = useAuth()
  const location = useLocation()

  if (checkError) {
    return (
      <div className="state-box state-box--error state-box--page" role="alert">
        <h2>Impossible de joindre StudyDoc</h2>
        <p>{checkError.message}</p>
        <button type="button" className="btn btn-secondary" onClick={retryCheck}>
          Réessayer
        </button>
      </div>
    )
  }
  if (user === undefined) {
    return (
      <div className="state-box state-box--page" role="status">
        <p>Chargement…</p>
      </div>
    )
  }
  if (user === null) {
    // Remember where the student wanted to go, to come back after login
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }
  return children
}
