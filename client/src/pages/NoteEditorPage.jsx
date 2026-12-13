import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { ArrowLeft, FileText } from 'lucide-react'
import { deleteNote, getNote, updateNote } from '../api/notes.js'
import { useCourses } from '../courses/useCourses.js'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import Markdown from '../components/Markdown.jsx'
import MarkdownToolbar from '../components/MarkdownToolbar.jsx'
import { applyFormat } from '../utils/markdownFormat.js'
import { courseStyle } from '../utils/courseColors.js'
import './NoteEditorPage.css'

const AUTOSAVE_MS = 1200 // save this long after the last keystroke

const STATUS_TEXT = {
  saved: 'Enregistré',
  dirty: 'Modifications non enregistrées',
  saving: 'Enregistrement…',
}

// A calm page to write one note. Changes are saved automatically shortly
// after the student stops typing (and on Ctrl+S / Cmd+S).
export default function NoteEditorPage() {
  const { courseId, noteId } = useParams()
  const { courses } = useCourses()
  const course = courses?.find((c) => c._id === courseId)
  const navigate = useNavigate()
  const location = useLocation()

  const [note, setNote] = useState(null) // the version stored on the server
  const [loadError, setLoadError] = useState(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [mode, setMode] = useState(location.state?.isNew ? 'write' : 'read')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const titleRef = useRef(null)
  const bodyRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    getNote(noteId)
      .then((loaded) => {
        if (cancelled) return
        setNote(loaded)
        setTitle(loaded.title)
        setBody(loaded.body)
      })
      .catch((err) => !cancelled && setLoadError(err))
    return () => {
      cancelled = true
    }
  }, [noteId])

  // A brand-new note: select its placeholder title so typing replaces it
  useEffect(() => {
    if (note && location.state?.isNew) titleRef.current?.select()
  }, [note, location.state])

  const dirty = note !== null && (title !== note.title || body !== note.body)
  const titleOk = title.trim().length > 0

  const save = useCallback(async () => {
    if (!dirty || !titleOk || saving) return
    setSaving(true)
    setSaveError(null)
    try {
      setNote(await updateNote(noteId, { title, body }))
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSaving(false)
    }
  }, [dirty, titleOk, saving, noteId, title, body, setNote, setSaving, setSaveError])

  // Autosave: each change restarts the timer, so it fires once typing pauses
  useEffect(() => {
    if (!dirty || !titleOk || saveError) return
    const timer = setTimeout(save, AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [dirty, titleOk, saveError, save])

  // Closing the tab with unsaved text: the browser asks for confirmation
  useEffect(() => {
    if (!dirty) return
    const warn = (event) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function handleKeyDown(event) {
    if (!(event.ctrlKey || event.metaKey)) return
    if (event.key === 's') {
      event.preventDefault() // not the browser's "save page"
      save()
    }
    // Bold and italic shortcuts, only while writing the text
    if (event.target === bodyRef.current && (event.key === 'b' || event.key === 'i')) {
      event.preventDefault()
      applyFormat(event.key === 'b' ? 'bold' : 'italic', bodyRef.current, setBody)
    }
  }

  const backLink = (
    <Link to={`/courses/${courseId}/notes`} className="back-link">
      <ArrowLeft size={16} aria-hidden="true" />
      {course ? `Notes · ${course.name}` : 'Notes du cours'}
    </Link>
  )

  if (loadError) {
    const gone = ['NOTE_NOT_FOUND', 'INVALID_ID'].includes(loadError.code)
    return (
      <div className="page">
        {backLink}
        <div className={`state-box${gone ? '' : ' state-box--error'}`} role="alert">
          <h2>{gone ? 'Cette note n’existe plus' : 'Impossible de charger la note'}</h2>
          <p>{gone ? 'Elle a peut-être été supprimée.' : loadError.message}</p>
        </div>
      </div>
    )
  }
  if (note === null) {
    return (
      <div className="page">
        {backLink}
        <div className="state-box" role="status">
          <p>Chargement de la note…</p>
        </div>
      </div>
    )
  }

  const status = saving ? 'saving' : dirty ? 'dirty' : 'saved'
  const statusText = !titleOk ? 'Le titre est obligatoire' : saveError ?? STATUS_TEXT[status]

  return (
    <div className="page note-page" style={courseStyle(course)} onKeyDown={handleKeyDown}>
      {backLink}

      <div className="note-toolbar">
        <div className="segmented" role="tablist" aria-label="Mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'read'}
            onClick={() => setMode('read')}
          >
            Lecture
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'write'}
            onClick={() => setMode('write')}
          >
            Écriture
          </button>
        </div>
        <span
          className={`save-status${saveError || !titleOk ? ' save-status--error' : ''}`}
          role="status"
        >
          {statusText}
        </span>
        {saveError && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setSaveError(null); save() }}>
            Réessayer
          </button>
        )}
        <button type="button" className="btn btn-quiet btn-sm toolbar-end" onClick={() => setDeleting(true)}>
          Supprimer
        </button>
      </div>

      {mode === 'write' ? (
        <>
          <input
            ref={titleRef}
            className="note-title-input"
            value={title}
            maxLength={160}
            aria-label="Titre de la note"
            onChange={(event) => setTitle(event.target.value)}
          />
          <MarkdownToolbar textareaRef={bodyRef} onChange={setBody} />
          <textarea
            ref={bodyRef}
            className="note-body-input"
            value={body}
            maxLength={20000}
            aria-label="Contenu de la note (Markdown)"
            placeholder="Écrivez ici…"
            onChange={(event) => setBody(event.target.value)}
          />
          <p className="field-hint">
            Enregistrement automatique. Ctrl+S pour enregistrer tout de suite,
            Ctrl+B gras, Ctrl+I italique. Le Markdown fonctionne aussi.
          </p>
        </>
      ) : (
        <article>
          <h1 className="note-title">{title}</h1>
          {body.trim() ? (
            <Markdown>{body}</Markdown>
          ) : (
            <p className="note-empty">
              Cette note est vide.{' '}
              <button type="button" className="link-button" onClick={() => setMode('write')}>
                Commencer à écrire
              </button>
            </p>
          )}
        </article>
      )}

      {note.document && (
        <p className="note-source">
          <FileText size={16} aria-hidden="true" />
          Source :{' '}
          <Link
            to={`/courses/${courseId}/documents/${note.document._id}${note.page ? `?page=${note.page}` : ''}`}
          >
            {note.document.originalName}
            {note.page && `, page ${note.page}`}
          </Link>
        </p>
      )}

      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Supprimer cette note ?"
        text={`« ${note.title} » sera définitivement supprimée.`}
        onConfirm={async () => {
          await deleteNote(noteId)
          navigate(`/courses/${courseId}/notes`, { replace: true })
        }}
      />
    </div>
  )
}
