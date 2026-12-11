import { useEffect, useState } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router'
import { Plus } from 'lucide-react'
import { createNote, listNotes } from '../api/notes.js'
import { formatDate } from '../utils/format.js'
import './CourseNotesTab.css'

// First words of a note, without Markdown symbols, for the list
function excerpt(markdown) {
  const plain = markdown
    .replace(/[#>*_`~-]+/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > 180 ? `${plain.slice(0, 179)}…` : plain
}

export default function CourseNotesTab() {
  const { course } = useOutletContext()
  const navigate = useNavigate()
  const [notes, setNotes] = useState(null)
  const [error, setError] = useState(null)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState(null)

  useEffect(() => {
    let cancelled = false
    listNotes(course._id)
      .then((data) => !cancelled && setNotes(data))
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [course._id])

  // A new note is created right away, then opened in the editor
  async function newNote() {
    setCreating(true)
    setCreateError(null)
    try {
      const note = await createNote({ courseId: course._id, title: 'Nouvelle note' })
      navigate(`/courses/${course._id}/notes/${note._id}`, { state: { isNew: true } })
    } catch (err) {
      setCreateError(err.message)
      setCreating(false)
    }
  }

  let content
  if (error) {
    content = (
      <div className="state-box state-box--error" role="alert">
        <h2>Impossible de charger les notes</h2>
        <p>{error.message}</p>
      </div>
    )
  } else if (notes === null) {
    content = (
      <div className="state-box" role="status">
        <p>Chargement des notes…</p>
      </div>
    )
  } else if (notes.length === 0) {
    content = (
      <div className="state-box">
        <h2>Pas encore de notes</h2>
        <p>
          Écrivez vos propres résumés ici, ou gardez une réponse du document
          avec « Enregistrer en note » dans la vue d’étude.
        </p>
      </div>
    )
  } else {
    content = (
      <ul className="note-list">
        {notes.map((note) => (
          <li key={note._id}>
            <Link to={`/courses/${course._id}/notes/${note._id}`} className="note-item">
              <span className="note-item-title">{note.title}</span>
              {note.body && <span className="note-item-excerpt">{excerpt(note.body)}</span>}
              <span className="note-item-meta">
                {note.document && (
                  <>
                    {note.document.originalName}
                    {note.page && `, p. ${note.page}`} ·{' '}
                  </>
                )}
                Modifiée le {formatDate(note.updatedAt)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <>
      <div className="page-header tab-header">
        <h2 className="section-title">Notes</h2>
        <button type="button" className="btn btn-primary" onClick={newNote} disabled={creating}>
          <Plus size={16} aria-hidden="true" />
          Nouvelle note
        </button>
      </div>
      {createError && (
        <p className="form-error" role="alert">
          {createError}
        </p>
      )}
      {content}
    </>
  )
}
