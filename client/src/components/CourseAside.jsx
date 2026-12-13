import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { MessageCircleQuestion, NotebookPen, Plus } from 'lucide-react'
import { createNote, listNotes } from '../api/notes.js'
import { getCardStats } from '../api/cards.js'
import { formatShortDate } from '../utils/format.js'
import './CourseAside.css'

const RECENT_NOTES = 3

// Beside the course's files: its latest notes and its questions, so the
// student moves between reading, writing and revising without a detour.
export default function CourseAside({ course }) {
  const navigate = useNavigate()
  const [notes, setNotes] = useState(null)
  const [notesError, setNotesError] = useState(null)
  const [stats, setStats] = useState(null)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState(null)

  useEffect(() => {
    let cancelled = false
    listNotes(course._id)
      .then((data) => !cancelled && setNotes(data))
      .catch((err) => !cancelled && setNotesError(err))
    getCardStats()
      .then((data) => !cancelled && setStats(data.byCourse.find((row) => row.course === course._id) ?? null))
      .catch(() => {}) // only a hint: the counts on the course header stay right
    return () => {
      cancelled = true
    }
  }, [course._id])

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

  const cardCount = course.cardCount ?? 0
  const due = stats?.due ?? 0

  return (
    <aside className="course-aside" aria-label="Notes et questions du cours">
      <section className="aside-panel" aria-labelledby="aside-notes-title">
        <div className="aside-head">
          <h2 id="aside-notes-title" className="aside-title">
            <NotebookPen size={16} aria-hidden="true" />
            Notes personnelles
          </h2>
          <button
            type="button"
            className="btn btn-quiet-neutral btn-sm aside-add"
            onClick={newNote}
            disabled={creating}
            aria-label="Nouvelle note"
            title="Nouvelle note"
          >
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>
        {createError && (
          <p className="aside-error" role="alert">
            {createError}
          </p>
        )}
        {notesError ? (
          <p className="aside-error" role="alert">
            Notes indisponibles : {notesError.message}
          </p>
        ) : notes === null ? (
          <p className="aside-muted">Chargement…</p>
        ) : notes.length === 0 ? (
          <p className="aside-muted">Prenez vos notes ici, ou enregistrez une réponse de l’assistant.</p>
        ) : (
          <>
            <ul className="aside-list">
              {notes.slice(0, RECENT_NOTES).map((note) => (
                <li key={note._id}>
                  <Link to={`notes/${note._id}`} relative="path" className="aside-item">
                    <span className="aside-item-title">{note.title}</span>
                    <span className="aside-item-meta">{formatShortDate(note.updatedAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link to="notes" className="aside-more">
              Toutes les notes ({notes.length})
            </Link>
          </>
        )}
      </section>

      <section className="aside-panel" aria-labelledby="aside-quiz-title">
        <div className="aside-head">
          <h2 id="aside-quiz-title" className="aside-title">
            <MessageCircleQuestion size={16} aria-hidden="true" />
            Quiz / Q&amp;A
          </h2>
        </div>
        {cardCount === 0 ? (
          <p className="aside-muted">
            Testez vos connaissances avec vos propres questions, ou créez-en à partir des
            réponses de l’assistant.
          </p>
        ) : (
          <p className="aside-muted">
            {cardCount} question{cardCount > 1 ? 's' : ''}
            {due > 0 ? ` · ${due} à réviser aujourd’hui` : ' · rien à réviser aujourd’hui'}
          </p>
        )}
        <div className="aside-actions">
          <Link to="revision" className="btn btn-secondary btn-sm">
            Voir les questions
          </Link>
          {due > 0 && (
            <Link to={`/courses/${course._id}/review`} className="btn btn-primary btn-sm">
              Réviser
            </Link>
          )}
        </div>
      </section>
    </aside>
  )
}
