import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeft, Check, RotateCcw, X } from 'lucide-react'
import { listDueCards, reviewCard } from '../api/cards.js'
import { useCourses } from '../courses/useCourses.js'
import { courseStyle } from '../utils/courseColors.js'
import './ReviewPage.css'

// A review session: one card at a time. The student reads the question,
// tries to remember, shows the answer, then says honestly whether they knew it.
// Express applies the Leitner rule (services/leitner.js) to each answer.
// /review → every course; /courses/:courseId/review → one course.
export default function ReviewPage() {
  const { courseId } = useParams()
  const { courses } = useCourses()
  const courseOf = (id) => courses?.find((c) => c._id === id)
  const sessionCourse = courseId ? courseOf(courseId) : null

  const [queue, setQueue] = useState(null) // the cards of this session
  const [loadError, setLoadError] = useState(null)
  const [position, setPosition] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [results, setResults] = useState([]) // [{ card, known }]
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState(null)

  useEffect(() => {
    let cancelled = false
    listDueCards(courseId)
      .then((cards) => !cancelled && setQueue(cards))
      .catch((err) => !cancelled && setLoadError(err))
    return () => {
      cancelled = true
    }
  }, [courseId])

  const card = queue?.[position]
  const finished = queue !== null && position >= queue.length

  const answer = useCallback(
    async (known) => {
      if (!card || !revealed || sending) return
      setSending(true)
      setSendError(null)
      try {
        await reviewCard(card._id, known)
        setResults((previous) => [...previous, { card, known }])
        setPosition((p) => p + 1)
        setRevealed(false)
      } catch (err) {
        setSendError(err.message)
      } finally {
        setSending(false)
      }
    },
    [card, revealed, sending, setSending, setSendError, setResults, setPosition, setRevealed],
  )

  // Keyboard: Space or Enter shows the answer, then 1 = no, 2 = yes
  useEffect(() => {
    function onKey(event) {
      if (event.target.closest('button, a, input, textarea')) return
      if (!revealed && (event.key === ' ' || event.key === 'Enter')) {
        event.preventDefault()
        setRevealed(true)
      } else if (revealed && (event.key === '1' || event.key === 'ArrowLeft')) {
        answer(false)
      } else if (revealed && (event.key === '2' || event.key === 'ArrowRight')) {
        answer(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [revealed, answer])

  const backTo = courseId ? `/courses/${courseId}/revision` : '/'
  const backLink = (
    <Link to={backTo} className="back-link">
      <ArrowLeft size={16} aria-hidden="true" />
      {sessionCourse ? `Révision · ${sessionCourse.name}` : 'Retour à l’accueil'}
    </Link>
  )

  if (loadError) {
    return (
      <div className="page review-page">
        {backLink}
        <div className="state-box state-box--error" role="alert">
          <h2>Impossible de charger les fiches</h2>
          <p>{loadError.message}</p>
        </div>
      </div>
    )
  }
  if (queue === null) {
    return (
      <div className="page review-page">
        {backLink}
        <div className="state-box" role="status">
          <p>Préparation de la séance…</p>
        </div>
      </div>
    )
  }
  if (queue.length === 0) {
    return (
      <div className="page review-page">
        {backLink}
        <div className="state-box state-box--welcome">
          <h2>Rien à réviser aujourd’hui</h2>
          <p>
            Toutes vos fiches sont à jour. Elles reviendront d’elles-mêmes le
            jour prévu par leur boîte.
          </p>
        </div>
      </div>
    )
  }

  if (finished) {
    const missed = results.filter((r) => !r.known)
    return (
      <div className="page review-page" style={courseStyle(sessionCourse)}>
        {backLink}
        <div className="review-done">
          <h1>Séance terminée</h1>
          <p className="review-score">
            <strong>{results.length - missed.length}</strong> sue{results.length - missed.length > 1 ? 's' : ''} sur{' '}
            {results.length}
          </p>
          <p className="review-explain">
            Les fiches sues montent d’une boîte et reviendront plus tard.
            {missed.length > 0 && ' Les autres repartent en boîte 1 et reviendront demain.'}
          </p>
          {missed.length > 0 && (
            <section className="review-missed">
              <h2 className="section-title">À retravailler</h2>
              <ul>
                {missed.map(({ card: c }) => (
                  <li key={c._id}>
                    <span>{c.front}</span>
                    {c.document && (
                      <Link to={`/courses/${c.course}/documents/${c.document._id}${c.page ? `?page=${c.page}` : ''}`}>
                        Relire {c.page ? `la page ${c.page}` : 'le document'}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <Link to={backTo} className="btn btn-primary">
            Terminer
          </Link>
        </div>
      </div>
    )
  }

  const cardCourse = courseOf(card.course)
  return (
    <div className="page review-page" style={courseStyle(cardCourse)}>
      {backLink}
      <div className="review-progress">
        <span>
          Fiche {position + 1} sur {queue.length}
        </span>
        <span className="review-progress-track" aria-hidden="true">
          <span style={{ width: `${(position / queue.length) * 100}%` }} />
        </span>
      </div>

      <div className={`flashcard${revealed ? ' flashcard--flipped' : ''}`}>
        <div className="flashcard-inner">
          <section className="flashcard-face flashcard-front" aria-hidden={revealed}>
            {cardCourse && <p className="course-tag">{cardCourse.name}</p>}
            <p className="flashcard-text">{card.front}</p>
            <p className="flashcard-meta">Boîte {card.box}</p>
          </section>
          <section className="flashcard-face flashcard-back" aria-hidden={!revealed}>
            <p className="flashcard-question">{card.front}</p>
            <p className="flashcard-answer">{card.back}</p>
            {card.document && (
              <p className="flashcard-meta">
                Source : {card.document.originalName}
                {card.page && `, p. ${card.page}`}
              </p>
            )}
          </section>
        </div>
      </div>

      {sendError && (
        <p className="form-error" role="alert">
          {sendError}
        </p>
      )}

      <div className="review-actions">
        {!revealed ? (
          <button type="button" className="btn btn-primary btn-lg" onClick={() => setRevealed(true)}>
            <RotateCcw size={18} aria-hidden="true" />
            Afficher la réponse
          </button>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-answer btn-answer--no btn-lg"
              onClick={() => answer(false)}
              disabled={sending}
            >
              <X size={18} aria-hidden="true" />
              Je ne savais pas
            </button>
            <button
              type="button"
              className="btn btn-answer btn-answer--yes btn-lg"
              onClick={() => answer(true)}
              disabled={sending}
            >
              <Check size={18} aria-hidden="true" />
              Je savais
            </button>
          </>
        )}
      </div>
      <p className="review-keys">
        {revealed ? 'Clavier : 1 = je ne savais pas, 2 = je savais' : 'Clavier : Espace pour retourner la fiche'}
      </p>
      {/* Screen readers hear the answer when the card turns */}
      <p className="visually-hidden" aria-live="polite">
        {revealed ? `Réponse : ${card.back}` : ''}
      </p>
    </div>
  )
}
