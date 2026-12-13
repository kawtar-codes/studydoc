import { useState } from 'react'
import { Link } from 'react-router'
import { Layers, NotebookPen } from 'lucide-react'
import { createNote } from '../api/notes.js'
import { createCard } from '../api/cards.js'
import { cardFromAnswer, noteFromAnswer } from '../utils/fromAnswer.js'

// One button that creates something from the answer, then says it is done.
function SaveButton({ icon, label, doneLabel, create, link }) {
  const [created, setCreated] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function handleClick() {
    setBusy(true)
    setError(null)
    try {
      setCreated(await create())
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (created) {
    return (
      <span className="action-done" role="status">
        {doneLabel} · <Link to={link(created)}>Ouvrir</Link>
      </span>
    )
  }
  return (
    <>
      <button type="button" className="btn btn-secondary btn-sm" onClick={handleClick} disabled={busy}>
        {icon}
        {busy ? 'Enregistrement…' : label}
      </button>
      {error && (
        <span className="action-error" role="alert">
          {error}
        </span>
      )}
    </>
  )
}

// Under an answer in the study view: keep it as a note, or as a revision card.
export default function AnswerActions({ message, doc, courseId }) {
  return (
    <>
      <SaveButton
        icon={<NotebookPen size={15} aria-hidden="true" />}
        label="Enregistrer en note"
        doneLabel="Note enregistrée"
        create={() => createNote(noteFromAnswer(message, doc._id, courseId))}
        link={(note) => `/courses/${courseId}/notes/${note._id}`}
      />
      <SaveButton
        icon={<Layers size={15} aria-hidden="true" />}
        label="Ajouter au quiz"
        doneLabel="Question ajoutée au quiz"
        create={() => createCard(cardFromAnswer(message, doc._id, courseId))}
        link={() => `/courses/${courseId}/revision`}
      />
    </>
  )
}
