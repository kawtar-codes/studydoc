import { useState } from 'react'
import { createCard, updateCard } from '../api/cards.js'
import Dialog from './Dialog.jsx'

// Writes a question by hand (no `card` prop) or edits one.
// sets: the course's revision sets, to file the question in one (optional).
// defaultSetId: the set chosen for a new question.
export default function CardDialog({ open, onClose, courseId, card, onSaved, sets = [], defaultSetId = '' }) {
  return (
    <Dialog open={open} onClose={onClose} title={card ? 'Modifier la question' : 'Nouvelle question'} wide>
      {open && (
        <CardForm
          key={card?._id ?? 'new'}
          courseId={courseId}
          card={card}
          sets={sets}
          defaultSetId={defaultSetId}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </Dialog>
  )
}

function CardForm({ courseId, card, sets, defaultSetId, onClose, onSaved }) {
  const [front, setFront] = useState(card?.front ?? '')
  const [back, setBack] = useState(card?.back ?? '')
  const [setId, setSetId] = useState(card ? (card.cardSet ?? '') : defaultSetId)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const saved = card
        ? await updateCard(card._id, { front, back, setId: setId || null })
        : await createCard({ courseId, front, back, setId: setId || null })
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
        <span className="field-label">Question</span>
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
        <span className="field-label">Réponse</span>
        <textarea
          className="textarea"
          rows={5}
          maxLength={5000}
          required
          value={back}
          onChange={(event) => setBack(event.target.value)}
        />
      </label>
      {sets.length > 0 && (
        <label className="field">
          <span className="field-label">Série</span>
          <select className="select" value={setId} onChange={(event) => setSetId(event.target.value)}>
            <option value="">Aucune série</option>
            {sets.map((set) => (
              <option key={set._id} value={set._id}>
                {set.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {card && (
        <p className="field-hint">Modifier une question ne change pas sa boîte ni sa date de révision.</p>
      )}
      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
          Annuler
        </button>
        <button type="submit" className="btn btn-primary" disabled={saving || !front.trim() || !back.trim()}>
          {saving ? 'Enregistrement…' : card ? 'Enregistrer' : 'Créer la question'}
        </button>
      </div>
    </form>
  )
}
