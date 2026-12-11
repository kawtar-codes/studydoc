import { useState } from 'react'
import { createCard, updateCard } from '../api/cards.js'
import Dialog from './Dialog.jsx'

// Writes a card by hand (no `card` prop) or edits one.
export default function CardDialog({ open, onClose, courseId, card, onSaved }) {
  return (
    <Dialog open={open} onClose={onClose} title={card ? 'Modifier la fiche' : 'Nouvelle fiche'} wide>
      {open && (
        <CardForm key={card?._id ?? 'new'} courseId={courseId} card={card} onClose={onClose} onSaved={onSaved} />
      )}
    </Dialog>
  )
}

function CardForm({ courseId, card, onClose, onSaved }) {
  const [front, setFront] = useState(card?.front ?? '')
  const [back, setBack] = useState(card?.back ?? '')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const saved = card
        ? await updateCard(card._id, { front, back })
        : await createCard({ courseId, front, back })
      onSaved(saved)
      onClose()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <form className="form" onSubmit={handleSubmit}>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <label className="field">
        <span className="field-label">Recto : la question</span>
        <textarea
          className="textarea"
          rows={2}
          maxLength={500}
          required
          autoFocus
          value={front}
          onChange={(event) => setFront(event.target.value)}
        />
      </label>
      <label className="field">
        <span className="field-label">Verso : la réponse</span>
        <textarea
          className="textarea"
          rows={5}
          maxLength={5000}
          required
          value={back}
          onChange={(event) => setBack(event.target.value)}
        />
      </label>
      {card && (
        <p className="field-hint">Modifier une fiche ne change pas sa boîte ni sa date de révision.</p>
      )}
      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
          Annuler
        </button>
        <button type="submit" className="btn btn-primary" disabled={saving || !front.trim() || !back.trim()}>
          {saving ? 'Enregistrement…' : card ? 'Enregistrer' : 'Créer la fiche'}
        </button>
      </div>
    </form>
  )
}
