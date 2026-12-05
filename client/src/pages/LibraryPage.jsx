import { useEffect, useState } from 'react'
import { listDocuments } from '../api/documents.js'
import './LibraryPage.css'

export default function LibraryPage() {
  // null = not loaded yet, [] = loaded but empty
  const [documents, setDocuments] = useState(null)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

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
  } else if (documents.length === 0) {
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
          <li key={doc._id}>{doc.originalName}</li>
        ))}
      </ul>
    )
  }

  return (
    <>
      <h1>Mes documents</h1>
      {content}
    </>
  )
}
