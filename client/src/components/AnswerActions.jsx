import { useState } from 'react'
import { Link } from 'react-router'
import { NotebookPen } from 'lucide-react'
import { createNote } from '../api/notes.js'
import { noteFromAnswer } from '../utils/fromAnswer.js'

// Buttons under an answer in the study view: keep it as a note.
export default function AnswerActions({ message, doc, courseId }) {
  const [note, setNote] = useState(null) // the created note
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function saveAsNote() {
    setBusy(true)
    setError(null)
    try {
      setNote(await createNote(noteFromAnswer(message, doc._id, courseId)))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {note ? (
        <span className="action-done" role="status">
          Note enregistrée ·{' '}
          <Link to={`/courses/${courseId}/notes/${note._id}`}>Ouvrir</Link>
        </span>
      ) : (
        <button type="button" className="btn btn-secondary btn-sm" onClick={saveAsNote} disabled={busy}>
          <NotebookPen size={15} aria-hidden="true" />
          {busy ? 'Enregistrement…' : 'Enregistrer en note'}
        </button>
      )}
      {error && (
        <span className="action-error" role="alert">
          {error}
        </span>
      )}
    </>
  )
}
