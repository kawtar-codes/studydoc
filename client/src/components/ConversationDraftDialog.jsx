import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { createCard } from '../api/cards.js'
import { createCardSet } from '../api/cardSets.js'
import { draftNote, draftQuiz } from '../api/messages.js'
import { createNote } from '../api/notes.js'
import { AI_MAX_TURNS, QUIZ_COUNTS, cardsFromAi, noteFromAi } from '../utils/aiDrafts.js'
import { compileCards, compileNote, usableTurns } from '../utils/fromConversation.js'
import { formatShortDate } from '../utils/format.js'
import { applyFormat } from '../utils/markdownFormat.js'
import Dialog from './Dialog.jsx'
import MarkdownToolbar from './MarkdownToolbar.jsx'
import './ConversationDraftDialog.css'

const TITLES = {
  note: 'Note à partir de la conversation',
  set: 'Série de révision à partir de la conversation',
}

// Turns a conversation into a note or a revision set, in three steps:
// pick the turns, review and edit the draft, save. Two kinds of draft, and
// the screen always says which one it shows:
// - written by the AI from the document's passages (takes minutes on a PC
//   without GPU, can be cancelled);
// - compiled without AI: the student's questions and the assistant's answers.
export default function ConversationDraftDialog({ open, mode, onClose, messages, doc, courseId }) {
  return (
    <Dialog open={open} onClose={onClose} title={TITLES[mode] ?? ''} size="xl">
      {open && (
        <DraftFlow key={mode} mode={mode} onClose={onClose} messages={messages} doc={doc} courseId={courseId} />
      )}
    </Dialog>
  )
}

function DraftFlow({ mode, onClose, messages, doc, courseId }) {
  const turns = usableTurns(messages)
  const [step, setStep] = useState('pick') // pick → draft → done
  const [picked, setPicked] = useState(() => new Set(turns.map((m) => m._id)))
  const [saved, setSaved] = useState(null) // what was created, for the last step
  const [count, setCount] = useState(5) // quiz questions asked of the AI
  const [aiDraft, setAiDraft] = useState(null) // null = compiled without AI

  const chosen = turns.filter((m) => picked.has(m._id))
  const tooManyForAi = chosen.length > AI_MAX_TURNS

  if (step === 'generating') {
    return (
      <Generating
        mode={mode}
        doc={doc}
        chosen={chosen}
        count={count}
        onDone={(draft) => {
          setAiDraft({ ...draft, asked: count })
          setStep('draft')
        }}
        onCompiled={() => {
          setAiDraft(null)
          setStep('draft')
        }}
        onBack={() => setStep('pick')}
      />
    )
  }

  if (step === 'done') {
    return <Done mode={mode} saved={saved} courseId={courseId} onClose={onClose} />
  }

  if (step === 'pick') {
    const all = picked.size === turns.length
    return (
      <div className="draft">
        <p className="draft-intro">
          Choisissez les échanges à utiliser. L’IA rédige un brouillon à partir des passages
          du document liés à ces questions ; vous pourrez le relire et le modifier avant de
          l’enregistrer.
        </p>
        <div className="draft-pick-head">
          <span>
            {picked.size} échange{picked.size > 1 ? 's' : ''} sur {turns.length}
          </span>
          <button
            type="button"
            className="link-button"
            onClick={() => setPicked(all ? new Set() : new Set(turns.map((m) => m._id)))}
          >
            {all ? 'Tout désélectionner' : 'Tout sélectionner'}
          </button>
        </div>
        <ul className="draft-turns">
          {turns.map((m) => (
            <li key={m._id}>
              <label className="draft-turn">
                <input
                  type="checkbox"
                  checked={picked.has(m._id)}
                  onChange={() =>
                    setPicked((previous) => {
                      const next = new Set(previous)
                      if (next.has(m._id)) next.delete(m._id)
                      else next.add(m._id)
                      return next
                    })
                  }
                />
                <span>
                  <span className="draft-turn-q">{m.question}</span>
                  <span className="draft-turn-a">{m.answer}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {messages.length > turns.length && (
          <p className="field-hint">
            Les questions sans réponse dans le document ne sont pas proposées.
          </p>
        )}
        {mode === 'set' && (
          <label className="field draft-count">
            <span className="field-label">Nombre de questions demandées à l’IA</span>
            <select className="select" value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {QUIZ_COUNTS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
        {tooManyForAi && (
          <p className="field-hint" role="status">
            L’IA accepte au plus {AI_MAX_TURNS} échanges à la fois : décochez-en{' '}
            {chosen.length - AI_MAX_TURNS}, ou préparez le brouillon sans IA.
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Annuler
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={chosen.length === 0}
            onClick={() => {
              setAiDraft(null)
              setStep('draft')
            }}
          >
            Brouillon sans IA
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={chosen.length === 0 || tooManyForAi}
            onClick={() => setStep('generating')}
          >
            {mode === 'note' ? 'Rédiger avec l’IA' : 'Générer avec l’IA'}
          </button>
        </div>
      </div>
    )
  }

  const finish = (result) => {
    setSaved(result)
    setStep('done')
  }
  const draftProps = { chosen, doc, courseId, aiDraft, onBack: () => setStep('pick'), onSaved: finish }
  return mode === 'note' ? <NoteDraft {...draftProps} /> : <SetDraft {...draftProps} />
}

// Waits for the AI draft. The real AI takes minutes on a PC without GPU:
// the screen says so, counts the seconds and lets the student cancel.
function Generating({ mode, doc, chosen, count, onDone, onCompiled, onBack }) {
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const controller = useRef(null)

  useEffect(() => {
    const abort = new AbortController()
    controller.current = abort
    const ids = chosen.map((m) => m._id)
    const call = mode === 'note' ? draftNote(doc._id, ids, abort.signal) : draftQuiz(doc._id, ids, count, abort.signal)
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000)
    call
      .then((draft) => onDone(draft))
      .catch((err) => {
        if (err.code !== 'ABORTED') setError(err.message)
      })
      .finally(() => clearInterval(timer))
    return () => {
      clearInterval(timer)
      abort.abort()
    }
    // One request per attempt; the inputs do not change on this screen.
  }, [attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  const elapsed = seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`

  if (error) {
    return (
      <div className="draft">
        <p className="form-error" role="alert">
          {error}
        </p>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            Retour
          </button>
          <button type="button" className="btn btn-secondary" onClick={onCompiled}>
            Brouillon sans IA
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setError(null)
              setSeconds(0)
              setAttempt((n) => n + 1)
            }}
          >
            Réessayer
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="draft">
      <div className="draft-waiting" role="status" aria-live="polite">
        <span className="pending-dots" aria-hidden="true" />
        <div>
          <p className="draft-waiting-title">
            {mode === 'note' ? 'L’IA rédige la note…' : 'L’IA écrit et vérifie les questions…'}
          </p>
          <p className="draft-waiting-hint">
            À partir de {chosen.length} échange{chosen.length > 1 ? 's' : ''} et des passages du document.
            Sur un ordinateur sans carte graphique, cela prend souvent 1 à 4 minutes. {elapsed}
          </p>
        </div>
      </div>
      <div className="form-actions">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            controller.current?.abort()
            onBack()
          }}
        >
          Annuler
        </button>
      </div>
    </div>
  )
}

function DraftNotice({ ai, mode, count, kept, asked }) {
  if (!ai) {
    return (
      <p className="draft-notice">
        Brouillon compilé à partir de {count} échange{count > 1 ? 's' : ''}, sans IA. Relisez-le,
        reformulez et supprimez ce qui ne vous sert pas.
      </p>
    )
  }
  return (
    <p className="draft-notice">
      {mode === 'note'
        ? `Brouillon rédigé par l’IA à partir des passages du document liés à ${count} échange${count > 1 ? 's' : ''}. `
        : `${kept} question${kept > 1 ? 's' : ''} écrite${kept > 1 ? 's' : ''} par l’IA et vérifiée${kept > 1 ? 's' : ''} sur les passages du document${kept < asked ? ` (${asked} demandées : les autres n’ont pas pu être vérifiées)` : ''}. `}
      Vérifiez chaque point avec les pages citées avant d’enregistrer.
    </p>
  )
}

function NoteDraft({ chosen, doc, courseId, aiDraft, onBack, onSaved }) {
  const [draft] = useState(() => (aiDraft ? noteFromAi(aiDraft) : compileNote(chosen, doc.originalName)))
  const [title, setTitle] = useState(draft.title)
  const [body, setBody] = useState(draft.body)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const bodyRef = useRef(null)

  async function save() {
    setSaving(true)
    setError(null)
    try {
      const note = await createNote({
        courseId,
        title,
        body,
        documentId: doc._id,
        origin: aiDraft ? 'ai' : 'conversation',
        messageIds: draft.messageIds,
      })
      onSaved({ note })
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  function handleKeyDown(event) {
    if ((event.ctrlKey || event.metaKey) && (event.key === 'b' || event.key === 'i')) {
      event.preventDefault()
      applyFormat(event.key === 'b' ? 'bold' : 'italic', bodyRef.current, setBody)
    }
  }

  return (
    <div className="draft">
      <DraftNotice ai={Boolean(aiDraft)} mode="note" count={chosen.length} />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <label className="field">
        <span className="field-label">Titre</span>
        <input className="input" maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="field">
        <span className="field-label" id="draft-body-label">
          Contenu
        </span>
        <MarkdownToolbar textareaRef={bodyRef} onChange={setBody} />
        <textarea
          ref={bodyRef}
          className="draft-body"
          aria-labelledby="draft-body-label"
          maxLength={20000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={handleKeyDown}
        />
      </div>
      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onBack} disabled={saving}>
          Retour
        </button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={saving || !title.trim()}>
          {saving ? 'Enregistrement…' : 'Enregistrer dans les notes'}
        </button>
      </div>
    </div>
  )
}

function SetDraft({ chosen, doc, courseId, aiDraft, onBack, onSaved }) {
  const [title, setTitle] = useState(
    () => `${doc.originalName.replace(/\.pdf$/i, '')} · ${formatShortDate(new Date().toISOString())}`,
  )
  const [items, setItems] = useState(() =>
    (aiDraft ? cardsFromAi(aiDraft.items) : compileCards(chosen)).map((item) => ({ ...item, state: 'draft' })),
  )
  const origin = aiDraft ? 'ai' : 'conversation'
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const pending = items.filter((item) => item.state === 'draft')
  const savedAlone = items.filter((item) => item.state === 'saved').length
  const complete = (item) => item.front.trim() && item.back.trim()

  const update = (key, changes) =>
    setItems((previous) => previous.map((item) => (item.key === key ? { ...item, ...changes } : item)))

  async function saveOne(item) {
    update(item.key, { state: 'saving', error: null })
    try {
      await createCard({
        courseId,
        front: item.front,
        back: item.back,
        documentId: doc._id,
        page: item.page ?? undefined,
        messageId: item.messageId,
        origin: aiDraft ? 'ai' : undefined,
      })
      update(item.key, { state: 'saved' })
    } catch (err) {
      update(item.key, { state: 'draft', error: err.message })
    }
  }

  async function saveAll() {
    setSaving(true)
    setError(null)
    try {
      const set = await createCardSet({
        courseId,
        title,
        documentId: doc._id,
        origin,
        cards: pending.map(({ front, back, page, messageId }) => ({ front, back, page: page ?? undefined, messageId })),
      })
      onSaved({ set, alone: savedAlone })
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <div className="draft">
      <DraftNotice
        ai={Boolean(aiDraft)}
        mode="set"
        count={chosen.length}
        kept={items.length}
        asked={aiDraft?.asked ?? items.length}
      />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <label className="field">
        <span className="field-label">Titre de la série</span>
        <input className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>

      <ol className="draft-cards">
        {items.map((item, index) => (
          <li key={item.key} className={`draft-card draft-card--${item.state}`}>
            <div className="draft-card-head">
              <span className="draft-card-num">Question {index + 1}</span>
              {item.page && <span className="draft-card-page">p. {item.page}</span>}
              {item.basis && (
                <span className="draft-card-basis">
                  {item.basis === 'conversation' ? 'Liée à vos questions' : 'Ailleurs dans le document'}
                </span>
              )}
              {item.state === 'saved' ? (
                <span className="draft-card-done" role="status">
                  Ajoutée au quiz
                </span>
              ) : item.state === 'removed' ? (
                <button type="button" className="link-button" onClick={() => update(item.key, { state: 'draft' })}>
                  Rétablir
                </button>
              ) : (
                <span className="draft-card-actions">
                  <button
                    type="button"
                    className="btn btn-quiet-neutral btn-sm"
                    disabled={item.state === 'saving' || !complete(item)}
                    onClick={() => saveOne(item)}
                  >
                    {item.state === 'saving' ? 'Ajout…' : 'Ajouter seule'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    disabled={item.state === 'saving'}
                    onClick={() => update(item.key, { state: 'removed' })}
                  >
                    Retirer
                  </button>
                </span>
              )}
            </div>
            {item.state === 'removed' ? (
              <p className="draft-card-removed">{item.front}</p>
            ) : (
              <>
                <label className="field">
                  <span className="visually-hidden">Question {index + 1}</span>
                  <textarea
                    className="textarea draft-card-front"
                    rows={2}
                    maxLength={500}
                    value={item.front}
                    readOnly={item.state !== 'draft'}
                    onChange={(e) => update(item.key, { front: e.target.value })}
                  />
                </label>
                <label className="field">
                  <span className="visually-hidden">Réponse {index + 1}</span>
                  <textarea
                    className="textarea"
                    rows={3}
                    maxLength={5000}
                    value={item.back}
                    readOnly={item.state !== 'draft'}
                    onChange={(e) => update(item.key, { back: e.target.value })}
                  />
                </label>
                {item.error && (
                  <p className="form-error" role="alert">
                    {item.error}
                  </p>
                )}
              </>
            )}
          </li>
        ))}
      </ol>

      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onBack} disabled={saving || savedAlone > 0}>
          Retour
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={saveAll}
          disabled={saving || !title.trim() || pending.length === 0 || !pending.every(complete)}
        >
          {saving
            ? 'Enregistrement…'
            : `Enregistrer la série (${pending.length} question${pending.length > 1 ? 's' : ''})`}
        </button>
      </div>
    </div>
  )
}

function Done({ mode, saved, courseId, onClose }) {
  return (
    <div className="draft">
      <p className="draft-done" role="status">
        {mode === 'note'
          ? `La note « ${saved.note.title} » est enregistrée dans les notes du cours.`
          : `La série « ${saved.set.title} » est enregistrée avec ${saved.set.cardCount} question${saved.set.cardCount > 1 ? 's' : ''}${saved.alone ? ` (et ${saved.alone} ajoutée${saved.alone > 1 ? 's' : ''} seule${saved.alone > 1 ? 's' : ''})` : ''}.`}
      </p>
      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Continuer à étudier
        </button>
        <Link
          className="btn btn-primary"
          to={mode === 'note' ? `/courses/${courseId}/notes/${saved.note._id}` : `/courses/${courseId}/revision`}
        >
          {mode === 'note' ? 'Ouvrir la note' : 'Voir le quiz'}
        </Link>
      </div>
    </div>
  )
}
