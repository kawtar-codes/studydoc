import { useEffect, useRef, useState } from 'react'
import { listDocuments, uploadDocument } from '../api/documents.js'
import { validatePdf } from '../utils/validatePdf.js'
import './LibraryPage.css'

export default function LibraryPage() {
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

    listDocuments()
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
  }, [reloadKey])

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
      const doc = await uploadDocument(file)
      // Newest first. The functional form uses the latest list, not a stale copy.
      setDocuments((previous) => [doc, ...previous])
    } catch (err) {
      setUploadError(err.message)
    } finally {
      setPendingName(null)
    }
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
        <h2>Aucun document pour le moment</h2>
        <p>Importez un PDF pour commencer à lui poser des questions.</p>
      </div>
    )
  } else {
    // Temporary list: replaced by real rows in the next stage.
    content = (
      <ul>
        {documents.map((doc) => (
          <li key={doc._id}>
            {doc.originalName} ({doc.status})
          </li>
        ))}
      </ul>
    )
  }

  return (
    <>
      <div className="page-header">
        <h1>Mes documents</h1>
        {documents !== null && (
          <>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => fileInputRef.current.click()}
              disabled={pendingName !== null}
            >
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
        <p className="inline-error" role="alert">
          {uploadError}
        </p>
      )}
      {pendingName && (
        <div className="pending-row" role="status">
          Indexation en cours : {pendingName}…
        </div>
      )}

      {content}
    </>
  )
}
