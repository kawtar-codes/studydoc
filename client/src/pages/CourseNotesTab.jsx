import { useEffect, useState } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router'
import { Plus, Search } from 'lucide-react'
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

const ORIGIN_LABEL = {
  answer: 'Réponse de l’assistant',
  conversation: 'Depuis la conversation',
  ai: 'Générée par l’IA',
}

const SORTS = {
  updated: { label: 'Modifiées récemment', compare: (a, b) => b.updatedAt.localeCompare(a.updatedAt) },
  created: { label: 'Créées récemment', compare: (a, b) => b.createdAt.localeCompare(a.createdAt) },
  title: { label: 'Titre (A → Z)', compare: (a, b) => a.title.localeCompare(b.title, 'fr') },
}

// Accents and case do not matter: "reseau" finds "Réseaux"
const fold = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export default function CourseNotesTab() {
  const { course } = useOutletContext()
  const navigate = useNavigate()
  const [notes, setNotes] = useState(null)
  const [error, setError] = useState(null)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('updated')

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
    const needle = fold(query.trim())
    const shown = notes
      .filter((note) => !needle || fold(`${note.title} ${note.body}`).includes(needle))
      .sort(SORTS[sort].compare)
    content = shown.length === 0 ? (
      <div className="state-box" role="status">
        <p>Aucune note ne contient « {query.trim()} ».</p>
      </div>
    ) : (
      <ul className="note-list">
        {shown.map((note) => (
          <li key={note._id}>
            <Link to={`/courses/${course._id}/notes/${note._id}`} className="note-item">
              <span className="note-item-title">{note.title}</span>
              {note.body && <span className="note-item-excerpt">{excerpt(note.body)}</span>}
              <span className="note-item-meta">
                {ORIGIN_LABEL[note.origin] && (
                  <span className="note-origin">{ORIGIN_LABEL[note.origin]}</span>
                )}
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
      {notes?.length > 1 && (
        <div className="notes-filters">
          <label className="notes-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              className="input"
              placeholder="Rechercher dans les notes"
              aria-label="Rechercher dans les notes"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <select
            className="select notes-sort"
            aria-label="Trier les notes"
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            {Object.entries(SORTS).map(([key, { label }]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      )}
      {content}
    </>
  )
}
