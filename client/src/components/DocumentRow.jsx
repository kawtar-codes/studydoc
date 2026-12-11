import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { formatDate, formatPages, formatSize } from '../utils/format.js'
import './DocumentRow.css'

const STATUS = {
  ready: { label: 'Prêt', className: 'badge-ready' },
  indexing: { label: 'Indexation en cours', className: 'badge-indexing' },
  error: { label: 'Erreur', className: 'badge-error' },
}

// onDelete(id) is provided by the page, which owns the list.
// It must reject when the deletion fails, so this row can show the message.
export default function DocumentRow({ doc, courseId, onDelete }) {
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState(null)

  const deleteButtonRef = useRef(null)
  const cancelButtonRef = useRef(null)
  const hasInteracted = useRef(false)

  // Keyboard users: move focus into the confirmation, and back out of it.
  useEffect(() => {
    if (!hasInteracted.current) return
    if (confirming) cancelButtonRef.current?.focus()
    else deleteButtonRef.current?.focus()
  }, [confirming])

  function askConfirmation() {
    hasInteracted.current = true
    setConfirming(true)
  }

  function cancel() {
    setConfirming(false)
    setDeleteError(null)
  }

  async function confirmDelete() {
    setDeleting(true)
    setDeleteError(null)
    try {
      await onDelete(doc._id)
      // Success: the page removes this row, so there is nothing left to update.
    } catch (err) {
      setDeleteError(err.message)
      setDeleting(false)
    }
  }

  if (confirming) {
    return (
      <li className="doc-row doc-row--confirm">
        <div className="doc-main">
          <p className="confirm-title">
            Supprimer «&nbsp;{doc.originalName}&nbsp;» ?
          </p>
          <p className="doc-meta">
            Le document et l’historique de sa conversation seront définitivement
            supprimés.
          </p>
          {deleteError && (
            <p className="doc-error" role="alert">
              {deleteError}
            </p>
          )}
        </div>
        <div className="doc-side">
          <button
            ref={cancelButtonRef}
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={cancel}
            disabled={deleting}
          >
            Annuler
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={confirmDelete}
            disabled={deleting}
          >
            {deleting ? 'Suppression…' : 'Supprimer'}
          </button>
        </div>
      </li>
    )
  }

  const status = STATUS[doc.status] ?? { label: doc.status, className: '' }

  const details = [
    formatPages(doc.nbPages),
    formatSize(doc.size),
    formatDate(doc.createdAt),
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <li className="doc-row">
      <div className="doc-main">
        {doc.status === 'ready' ? (
          <Link className="doc-name" to={`/courses/${courseId}/documents/${doc._id}`}>
            {doc.originalName}
          </Link>
        ) : (
          <span className="doc-name">{doc.originalName}</span>
        )}
        <p className="doc-meta">{details}</p>
        {doc.status === 'error' && (
          <p className="doc-error">
            {doc.errorMessage ?? 'L’indexation de ce document a échoué.'}
          </p>
        )}
      </div>
      <div className="doc-side">
        <span className={`badge ${status.className}`}>{status.label}</span>
        <button
          ref={deleteButtonRef}
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={askConfirmation}
          aria-label={`Supprimer ${doc.originalName}`}
        >
          Supprimer
        </button>
      </div>
    </li>
  )
}
