import { useEffect, useRef, useState } from 'react'
import { useOutletContext } from 'react-router'
import { Upload } from 'lucide-react'
import {
  deleteDocument,
  listDocuments,
  uploadDocument,
} from '../api/documents.js'
import CourseAside from '../components/CourseAside.jsx'
import DocumentRow from '../components/DocumentRow.jsx'
import { useCourses } from '../courses/useCourses.js'
import { validatePdf } from '../utils/validatePdf.js'
import './CourseDocumentsTab.css'

const POLL_MS = 3000

// The "Fichiers" tab of a course: its PDFs (upload, delete), with the
// course's notes and questions beside them.
export default function CourseDocumentsTab() {
  const { course } = useOutletContext() // given by CourseLayout
  const { reload: reloadCourses } = useCourses() // refreshes documentCount
  // null = not loaded yet, [] = loaded but empty
  const [documents, setDocuments] = useState(null)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  // Upload state
  const [pendingName, setPendingName] = useState(null) // file being uploaded
  const [uploadError, setUploadError] = useState(null)
  const fileInputRef = useRef(null) // gives access to the hidden <input>

  useEffect(() => {
    let cancelled = false

    listDocuments(course._id)
      .then((data) => {
        if (!cancelled) setDocuments(data)
      })
      .catch((err) => {
        if (!cancelled) setError(err)
      })

    // Cleanup: if the component disappears (or the effect restarts)
    // before the answer arrives, ignore that answer.
    return () => {
      cancelled = true
    }
  }, [course._id, reloadKey])

  // Indexing runs in the background on the server: while a document is
  // "indexing", re-read the list every few seconds to see it become ready.
  const anyIndexing = documents?.some((doc) => doc.status === 'indexing') ?? false
  useEffect(() => {
    if (!anyIndexing) return
    const timer = setInterval(() => {
      listDocuments(course._id)
        .then(setDocuments)
        .catch(() => {}) // a missed check is retried at the next tick
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [anyIndexing, course._id])

  function retry() {
    setError(null)
    setDocuments(null)
    setReloadKey((key) => key + 1)
  }

  async function handleFileChange(event) {
    const file = event.target.files[0]
    // Reset the input so choosing the same file again still triggers onChange.
    event.target.value = ''
    if (!file) return

    const problem = validatePdf(file)
    if (problem) {
      setUploadError(problem)
      return
    }

    setUploadError(null)
    setPendingName(file.name)
    try {
      const doc = await uploadDocument(file, course._id)
      // Newest first. The functional form uses the latest list, not a stale copy.
      setDocuments((previous) => [doc, ...previous])
      reloadCourses()
    } catch (err) {
      setUploadError(err.message)
    } finally {
      setPendingName(null)
    }
  }

  // Passed to each row. Rejects on failure so the row can display the message.
  async function handleDelete(id) {
    try {
      await deleteDocument(id)
    } catch (err) {
      // Already deleted elsewhere (another tab): the goal is reached anyway.
      if (err.code !== 'DOCUMENT_NOT_FOUND') throw err
    }
    setDocuments((previous) => previous.filter((doc) => doc._id !== id))
    reloadCourses()
  }

  let content

  if (error) {
    content = (
      <div className="state-box state-box--error" role="alert">
        <h2>Impossible de charger vos documents</h2>
        <p>{error.message}</p>
        <button type="button" className="btn btn-secondary" onClick={retry}>
          Réessayer
        </button>
      </div>
    )
  } else if (documents === null) {
    content = (
      <div className="state-box" role="status">
        <p>Chargement de vos documents…</p>
      </div>
    )
  } else if (documents.length === 0 && !pendingName) {
    content = (
      <div className="state-box">
        <h2>Ajoutez le premier document de ce cours</h2>
        <p>
          Importez un PDF (20 Mo maximum) : vous pourrez ensuite le lire et
          lui poser des questions, avec les pages en sources.
        </p>
      </div>
    )
  } else {
    content = (
      <ul className="doc-list">
        {documents.map((doc) => (
          <DocumentRow
            key={doc._id}
            doc={doc}
            courseId={course._id}
            onDelete={handleDelete}
          />
        ))}
      </ul>
    )
  }

  return (
    <div className="files-layout">
      <div className="files-main">
        <div className="page-header tab-header">
          <h2 className="section-title">
            Fichiers du cours{documents?.length ? ` (${documents.length})` : ''}
          </h2>
          {documents !== null && (
            <>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => fileInputRef.current.click()}
                disabled={pendingName !== null}
              >
                <Upload size={16} aria-hidden="true" />
                Importer un PDF
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                hidden
                onChange={handleFileChange}
              />
            </>
          )}
        </div>

        {uploadError && (
          <div className="inline-error" role="alert">
            <span>{uploadError}</span>
            <button
              type="button"
              aria-label="Fermer ce message"
              onClick={() => setUploadError(null)}
            >
              Fermer
            </button>
          </div>
        )}
        {pendingName && (
          <div className="pending-row" role="status">
            Envoi de {pendingName}…
          </div>
        )}

        {content}
      </div>
      <CourseAside course={course} />
    </div>
  )
}
