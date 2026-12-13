import { useState } from 'react'
import { useAuth } from '../auth/useAuth.js'
import './SourcesToggle.css'

// "Afficher les sources": a display preference saved on the account.
// It only hides or shows the excerpts under each answer. Questions are
// always answered from the document, whatever its position.
export default function SourcesToggle() {
  const { user, updatePreferences } = useAuth()
  const [error, setError] = useState(null)
  const on = Boolean(user?.preferences?.showSources)

  async function toggle() {
    setError(null)
    try {
      await updatePreferences({ showSources: !on })
    } catch {
      setError('Préférence non enregistrée, réessayez.')
    }
  }

  return (
    <div className="sources-toggle">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        className="switch"
        title="Affiche les passages du PDF utilisés pour répondre à votre question."
        onClick={toggle}
      >
        <span className="switch-track" aria-hidden="true">
          <span className="switch-thumb" />
        </span>
        <span className="switch-label">Afficher les sources</span>
      </button>
      {error && (
        <span className="sources-toggle-error" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}
