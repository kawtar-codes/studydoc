import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { getDocument } from '../api/documents.js'
import { askQuestion, listMessages } from '../api/messages.js'
import ChatTurn from '../components/ChatTurn.jsx'
import QuestionForm from '../components/QuestionForm.jsx'
import { formatPages } from '../utils/format.js'
import './ChatPage.css'

// Errors meaning the document itself is gone: the whole page is replaced.
const GONE_CODES = ['DOCUMENT_NOT_FOUND', 'INVALID_ID']
// Errors meaning the document can no longer answer: reload it so the page
// shows its new status (Express has already set it to "error").
const NOT_READY_CODES = ['DOCUMENT_NOT_READY', 'INDEX_NOT_FOUND']

export default function ChatPage() {
  const { courseId, docId: id } = useParams() // read from the URL

  // null = not loaded yet
  const [doc, setDoc] = useState(null)
  const [messages, setMessages] = useState(null) // [] = loaded, no question yet
  const [error, setError] = useState(null) // page-level error (load failed)
  const [reloadKey, setReloadKey] = useState(0)

  // Asking state
  const [pendingQuestion, setPendingQuestion] = useState(null)
  const [askError, setAskError] = useState(null) // message shown above the form
  const endRef = useRef(null) // invisible element after the last turn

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

  // Keep the newest turn (or the pending one) in view.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, pendingQuestion])

  function retry() {
    setError(null)
    setDoc(null)
    setMessages(null)
    setAskError(null)
    setReloadKey((key) => key + 1)
  }

  // Decides how the page reacts to a failed question.
  async function reactToAskError(err) {
    if (GONE_CODES.includes(err.code)) {
      setError(err) // "Ce document n’existe plus"
      return
    }
    if (NOT_READY_CODES.includes(err.code)) {
      try {
        setDoc(await getDocument(id)) // now "error": the notice replaces the form
      } catch (reloadErr) {
        setError(reloadErr)
      }
      return
    }
    // Temporary problems (AI unavailable, network...): the student can retry.
    setAskError(err.message)
  }

  // Given to QuestionForm. Resolves true on success, false on failure.
  async function handleAsk(question) {
    setAskError(null)
    setPendingQuestion(question)
    try {
      const message = await askQuestion(id, question)
      // Functional form: append to the latest list, not a stale copy.
      setMessages((previous) => [...previous, message])
      return true
    } catch (err) {
      await reactToAskError(err)
      return false
    } finally {
      setPendingQuestion(null)
    }
  }

  let content

  if (error) {
    content = GONE_CODES.includes(error.code) ? (
      <div className="state-box" role="alert">
        <h2>Ce document n’existe plus</h2>
        <p>Il a peut-être été supprimé.</p>
        <Link to={`/courses/${courseId}`} className="btn btn-secondary">
          Retour au cours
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
    const meta = [
      formatPages(doc.nbPages),
      messages.length > 0
        ? `${messages.length} question${messages.length > 1 ? 's' : ''}`
        : null,
    ]
      .filter(Boolean)
      .join(' · ')

    content = (
      <>
        <div className="page-header chat-header">
          <div>
            <h1 className="chat-title">{doc.originalName}</h1>
            {meta && <p className="chat-meta">{meta}</p>}
          </div>
        </div>

        {doc.status === 'error' && (
          <div className="chat-notice chat-notice--error" role="status">
            {doc.errorMessage} Supprimez ce document dans le cours, puis
            importez-le à nouveau.
          </div>
        )}
        {doc.status === 'indexing' && (
          <div className="chat-notice chat-notice--progress" role="status">
            Ce document est en cours d’indexation. Revenez dans un instant.
          </div>
        )}

        {messages.length > 0 || pendingQuestion ? (
          <ol className="chat-log">
            {messages.map((message) => (
              <ChatTurn
                key={message._id}
                question={message.question}
                message={message}
              />
            ))}
            {pendingQuestion && <ChatTurn question={pendingQuestion} />}
          </ol>
        ) : (
          ready && (
            <div className="state-box">
              <h2>Posez votre première question</h2>
              <p>
                Les réponses viennent uniquement de ce document, avec les pages
                utilisées comme sources.
              </p>
              <p>Exemple : « Quels sont les points principaux du chapitre 1 ? »</p>
            </div>
          )
        )}
        <div ref={endRef} />

        {ready && (
          <div className="chat-composer">
            {askError && (
              <div className="inline-error" role="alert">
                <span>{askError}</span>
                <button
                  type="button"
                  aria-label="Fermer ce message"
                  onClick={() => setAskError(null)}
                >
                  Fermer
                </button>
              </div>
            )}
            <QuestionForm
              onSubmit={handleAsk}
              disabled={pendingQuestion !== null}
            />
          </div>
        )}
      </>
    )
  }

  return (
    <div className="page">
      <Link to={`/courses/${courseId}`} className="back-link">
        Retour au cours
      </Link>
      {content}
    </div>
  )
}
