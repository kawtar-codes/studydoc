import { useState } from 'react'
import Dialog from './Dialog.jsx'

// "Are you sure?" for actions that cannot be undone.
// onConfirm must return a promise; its error message is shown in the dialog.
export default function ConfirmDialog({
  open,
  onClose,
  title,
  text,
  confirmLabel = 'Supprimer',
  busyLabel = 'Suppression…',
  onConfirm,
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
      setBusy(false)
      onClose()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  function close() {
    if (busy) return
    setError(null)
    onClose()
  }

  return (
    <Dialog open={open} onClose={close} title={title}>
      <p className="dialog-text">{text}</p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={close} disabled={busy}>
          Annuler
        </button>
        <button type="button" className="btn btn-danger" onClick={confirm} disabled={busy}>
          {busy ? busyLabel : confirmLabel}
        </button>
      </div>
    </Dialog>
  )
}
