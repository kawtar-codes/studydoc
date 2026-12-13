import { useState } from 'react'
import { createCardSet, deleteCardSet, renameCardSet } from '../api/cardSets.js'
import Dialog from './Dialog.jsx'

// Creates a set (no `set` prop) or renames one. onSaved(set) gets the result.
export function CardSetTitleDialog({ open, onClose, courseId, set, onSaved }) {
  return (
    <Dialog open={open} onClose={onClose} title={set ? 'Renommer la série' : 'Nouvelle série'}>
      {open && <TitleForm key={set?._id ?? 'new'} courseId={courseId} set={set} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  )
}

function TitleForm({ courseId, set, onClose, onSaved }) {
  const [title, setTitle] = useState(set?.title ?? '')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const saved = set ? await renameCardSet(set._id, title) : await createCardSet({ courseId, title })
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
        <span className="field-label">Titre</span>
        <input
          className="input"
          required
          maxLength={120}
          autoFocus
          placeholder="Ex. Chapitre 3 : la couche transport"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
          Annuler
        </button>
        <button type="submit" className="btn btn-primary" disabled={saving || !title.trim()}>
          {saving ? 'Enregistrement…' : set ? 'Renommer' : 'Créer la série'}
        </button>
      </div>
    </form>
  )
}

// Deleting a set: the student chooses whether its questions go too.
export function CardSetDeleteDialog({ open, onClose, set, onDeleted }) {
  const [busy, setBusy] = useState(null) // 'keep' | 'all'
  const [error, setError] = useState(null)

  async function remove(withCards) {
    setBusy(withCards ? 'all' : 'keep')
    setError(null)
    try {
      await deleteCardSet(set._id, withCards)
      setBusy(null)
      onDeleted()
      onClose()
    } catch (err) {
      setError(err.message)
      setBusy(null)
    }
  }

  function close() {
    if (busy) return
    setError(null)
    onClose()
  }

  const count = set?.cardCount ?? 0
  return (
    <Dialog open={open} onClose={close} title={set ? `Supprimer « ${set.title} » ?` : ''}>
      <p className="dialog-text">
        {count > 0
          ? `Cette série contient ${count} question${count > 1 ? 's' : ''}. Vous pouvez les garder (elles restent dans le cours, sans série) ou les supprimer avec la série.`
          : 'Cette série est vide.'}
      </p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={close} disabled={busy !== null}>
          Annuler
        </button>
        {count > 0 && (
          <button type="button" className="btn btn-secondary" onClick={() => remove(false)} disabled={busy !== null}>
            {busy === 'keep' ? 'Suppression…' : 'Garder les questions'}
          </button>
        )}
        <button type="button" className="btn btn-danger" onClick={() => remove(true)} disabled={busy !== null}>
          {busy === 'all' ? 'Suppression…' : count > 0 ? 'Tout supprimer' : 'Supprimer'}
        </button>
      </div>
    </Dialog>
  )
}
