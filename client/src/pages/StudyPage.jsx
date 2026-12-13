import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeft, Layers, NotebookPen } from 'lucide-react'
import { getDocument } from '../api/documents.js'
import { askQuestion, listMessages } from '../api/messages.js'
import { useAuth } from '../auth/useAuth.js'
import { useCourses } from '../courses/useCourses.js'
import AnswerActions from '../components/AnswerActions.jsx'
import ChatTurn from '../components/ChatTurn.jsx'
import ConversationDraftDialog from '../components/ConversationDraftDialog.jsx'
import QuestionForm from '../components/QuestionForm.jsx'
import SourcesToggle from '../components/SourcesToggle.jsx'
import { courseStyle } from '../utils/courseColors.js'
import { formatPages } from '../utils/format.js'
import { usableTurns } from '../utils/fromConversation.js'
import './StudyPage.css'

// PDF.js is large: loaded only when a document is opened
const PdfReader = lazy(() => import('../components/PdfReader.jsx'))

// Errors meaning the document itself is gone: the whole page is replaced.
const GONE_CODES = ['DOCUMENT_NOT_FOUND', 'INVALID_ID']
// Errors meaning the document can no longer answer: reload it so the page
// shows its new status (Express has already set it to "error").
const NOT_READY_CODES = ['DOCUMENT_NOT_READY', 'INDEX_NOT_FOUND']
const POLL_MS = 3000 // how often to re-check a document that is indexing

// Reads ?page=12 from the address (links from notes and cards use it)
function initialPage() {
  const page = Number(new URLSearchParams(window.location.search).get('page'))
  return Number.isInteger(page) && page > 0 ? page : 1
}

// The study view: the PDF on the left, questions and answers on the right.
// Every page reference in an answer opens the PDF at that page.
export default function StudyPage() {
  const { courseId, docId: id } = useParams()
  const { courses } = useCourses()
  const course = courses?.find((c) => c._id === courseId)
  const { user } = useAuth()
  const showSources = Boolean(user?.preferences?.showSources)

  // null = not loaded yet
  const [doc, setDoc] = useState(null)
  const [messages, setMessages] = useState(null) // [] = loaded, no question yet
  const [error, setError] = useState(null) // page-level error (load failed)
  const [reloadKey, setReloadKey] = useState(0)

  // Asking state
  const [pendingQuestion, setPendingQuestion] = useState(null)
  const [askError, setAskError] = useState(null) // message shown above the form
  const logRef = useRef(null) // the scrolling conversation

  // PDF state: which page, and a counter that forces the viewer to jump
  const [pdfPage, setPdfPage] = useState(initialPage)
  const [jump, setJump] = useState(0)
  // Narrow screens show one pane at a time
  const [pane, setPane] = useState('chat')
  // 'note' or 'set': turning the conversation into study material
  const [drafting, setDrafting] = useState(null)

  useEffect(() => {
    let cancelled = false

    // Both requests start together. allSettled: a failing history does not
    // hide a document that loaded fine, and the reverse.
    Promise.allSettled([getDocument(id), listMessages(id)]).then(
      ([docResult, messagesResult]) => {
        if (cancelled) return
        if (docResult.status === 'rejected') return setError(docResult.reason)
        setDoc(docResult.value)
        if (messagesResult.status === 'rejected') return setError(messagesResult.reason)
        setMessages(messagesResult.value)
      },
    )

    return () => {
      cancelled = true
    }
  }, [id, reloadKey])

  // Indexing happens in the background: check again every few seconds
  // until the document is ready (or failed).
  const indexing = doc?.status === 'indexing'
  useEffect(() => {
    if (!indexing) return
    const timer = setInterval(() => {
      getDocument(id)
        .then((fresh) => fresh.status !== 'indexing' && setDoc(fresh))
        .catch(() => {}) // a missed check is retried at the next tick
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [id, indexing])

  // Keep the newest turn (or the pending one) in view.
  useEffect(() => {
    const log = logRef.current
    if (log) log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' })
  }, [messages, pendingQuestion])

  function openPage(page) {
    setPdfPage(page)
    setJump((n) => n + 1)
    setPane('pdf') // on phones, show the PDF
  }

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

  const backLink = (
    <Link to={`/courses/${courseId}`} className="back-link">
      <ArrowLeft size={16} aria-hidden="true" />
      {course ? course.name : 'Retour au cours'}
    </Link>
  )

  if (error) {
    return (
      <div className="page study-standalone">
        {backLink}
        {GONE_CODES.includes(error.code) ? (
          <div className="state-box" role="alert">
            <h2>Ce document n’existe plus</h2>
            <p>Il a peut-être été supprimé.</p>
            <Link to={`/courses/${courseId}`} className="btn btn-secondary">
              Retour au cours
            </Link>
          </div>
        ) : (
          <div className="state-box state-box--error" role="alert">
            <h2>Impossible de charger ce document</h2>
            <p>{error.message}</p>
            <button type="button" className="btn btn-secondary" onClick={retry}>
              Réessayer
            </button>
          </div>
        )}
      </div>
    )
  }

  if (doc === null || messages === null) {
    return (
      <div className="page study-standalone">
        {backLink}
        <div className="state-box" role="status">
          <p>Chargement du document…</p>
        </div>
      </div>
    )
  }

  const ready = doc.status === 'ready'
  const meta = [
    formatPages(doc.nbPages),
    messages.length > 0
      ? `${messages.length} question${messages.length > 1 ? 's' : ''}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="study" style={courseStyle(course)}>
      <header className="study-topbar">
        <h1 className="visually-hidden">{doc.originalName}</h1>
        {backLink}
        {meta && <p className="study-meta">{meta}</p>}
        <div className="pane-switch" role="tablist" aria-label="Affichage">
          <button
            type="button"
            role="tab"
            aria-selected={pane === 'pdf'}
            className="pane-tab"
            onClick={() => setPane('pdf')}
          >
            Document
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={pane === 'chat'}
            className="pane-tab"
            onClick={() => setPane('chat')}
          >
            Assistant
          </button>
        </div>
      </header>

      <div className="study-body" data-pane={pane}>
        <section className="study-pdf" aria-label="Document PDF">
          <Suspense fallback={<div className="pdf-loading" role="status">Chargement du lecteur…</div>}>
            <PdfReader
              key={doc._id}
              documentId={doc._id}
              title={doc.originalName}
              page={pdfPage}
              jump={jump}
            />
          </Suspense>
        </section>

        <section className="study-chat" aria-label="Assistant StudyDoc">
          <div className="chat-header">
            <h2 className="chat-header-title">Assistant StudyDoc</h2>
            <SourcesToggle />
          </div>
          {usableTurns(messages).length > 0 && (
            <div className="chat-tools" role="group" aria-label="Créer à partir de la conversation">
              <span className="chat-tools-label">Depuis la conversation :</span>
              <button type="button" className="btn btn-quiet-neutral btn-sm" onClick={() => setDrafting('note')}>
                <NotebookPen size={15} aria-hidden="true" />
                Note
              </button>
              <button type="button" className="btn btn-quiet-neutral btn-sm" onClick={() => setDrafting('set')}>
                <Layers size={15} aria-hidden="true" />
                Série de révision
              </button>
            </div>
          )}
          <div className="chat-scroll" ref={logRef}>
            {doc.status === 'error' && (
              <div className="chat-notice chat-notice--error" role="status">
                {doc.errorMessage} Supprimez ce document dans le cours, puis
                importez-le à nouveau.
              </div>
            )}
            {indexing && (
              <div className="chat-notice chat-notice--progress" role="status">
                Indexation en cours… Vous pouvez déjà lire le PDF ; les questions
                seront possibles dans un instant.
              </div>
            )}

            {messages.length > 0 || pendingQuestion ? (
              <ol className="chat-log">
                {messages.map((message) => (
                  <ChatTurn
                    key={message._id}
                    question={message.question}
                    message={message}
                    onOpenPage={openPage}
                    showSources={showSources}
                    actions={
                      // A refusal has nothing worth keeping
                      !message.refused && (
                        <AnswerActions message={message} doc={doc} courseId={courseId} />
                      )
                    }
                  />
                ))}
                {pendingQuestion && <ChatTurn question={pendingQuestion} />}
              </ol>
            ) : (
              ready && (
                <div className="chat-empty">
                  <h2>Posez votre première question</h2>
                  <p>
                    Les réponses viennent uniquement de ce document. Cliquez sur
                    une page citée pour l’ouvrir à gauche.
                  </p>
                  <p className="chat-example">
                    Exemple : « Quels sont les points principaux du chapitre 1 ? »
                  </p>
                </div>
              )
            )}
          </div>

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
        </section>
      </div>

      <ConversationDraftDialog
        open={drafting !== null}
        mode={drafting}
        onClose={() => setDrafting(null)}
        messages={messages}
        doc={doc}
        courseId={courseId}
      />
    </div>
  )
}
