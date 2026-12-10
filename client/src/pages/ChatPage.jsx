import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { getDocument } from '../api/documents.js'
import { listMessages } from '../api/messages.js'
import './ChatPage.css'

export default function ChatPage() {
  const { id } = useParams() // the document id, read from the URL

  // null = not loaded yet
  const [doc, setDoc] = useState(null)
  const [messages, setMessages] = useState(null) // [] = loaded, no question yet
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false

    // Both requests start together: the page waits for the slower one,
    // not for the sum of both.
    Promise.all([getDocument(id), listMessages(id)])
      .then(([loadedDoc, loadedMessages]) => {
        if (cancelled) return
        setDoc(loadedDoc)
        setMessages(loadedMessages)
      })
      .catch((err) => {
        if (!cancelled) setError(err)
      })

    return () => {
      cancelled = true
    }
  }, [id, reloadKey])

  function retry() {
    setError(null)
    setDoc(null)
    setMessages(null)
    setReloadKey((key) => key + 1)
  }

  let content

  if (error) {
    const gone = error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'INVALID_ID'
    content = gone ? (
      <div className="state-box" role="alert">
        <h2>Ce document n’existe plus</h2>
        <p>Il a peut-être été supprimé.</p>
        <Link to="/" className="btn btn-secondary">
          Retour à la bibliothèque
        </Link>
      </div>
    ) : (
      <div className="state-box state-box--error" role="alert">
        <h2>Impossible de charger la conversation</h2>
        <p>{error.message}</p>
        <button type="button" className="btn btn-secondary" onClick={retry}>
          Réessayer
        </button>
      </div>
    )
  } else if (doc === null || messages === null) {
    content = (
      <div className="state-box" role="status">
        <p>Chargement de la conversation…</p>
      </div>
    )
  } else {
    const ready = doc.status === 'ready'
    content = (
      <>
        <div className="page-header">
          <h1 className="chat-title">{doc.originalName}</h1>
        </div>

        {doc.status === 'error' && (
          <div className="chat-notice chat-notice--error" role="status">
            {doc.errorMessage} Supprimez ce document dans la bibliothèque, puis
            importez-le à nouveau.
          </div>
        )}
        {doc.status === 'indexing' && (
          <div className="chat-notice chat-notice--progress" role="status">
            Ce document est en cours d’indexation. Revenez dans un instant.
          </div>
        )}

        {messages.length > 0 ? (
          <ol className="chat-log">
            {messages.map((message) => (
              <li key={message._id} className="chat-turn">
                <p className="chat-question">{message.question}</p>
                <p className="chat-answer">{message.answer}</p>
              </li>
            ))}
          </ol>
        ) : (
          ready && (
            <div className="state-box">
              <p>Aucune question pour le moment.</p>
            </div>
          )
        )}
      </>
    )
  }

  return (
    <>
      <Link to="/" className="back-link">
        Retour à la bibliothèque
      </Link>
      {content}
    </>
  )
}
