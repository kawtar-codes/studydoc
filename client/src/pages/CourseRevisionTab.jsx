import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router'
import { Eye, EyeOff, FolderPlus, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { deleteCard, getCardStats, listCourseCards } from '../api/cards.js'
import { listCardSets } from '../api/cardSets.js'
import BoxBar from '../components/BoxBar.jsx'
import CardDialog from '../components/CardDialog.jsx'
import { CardSetDeleteDialog, CardSetTitleDialog } from '../components/CardSetDialogs.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { useCourses } from '../courses/useCourses.js'
import { endOfToday, relativeDay } from '../utils/dates.js'
import './CourseRevisionTab.css'

const ORIGIN_LABEL = {
  manual: 'Écrite à la main',
  conversation: 'Depuis la conversation',
  ai: 'Générée par l’IA',
}

// The "Quiz / Q&A" tab: the course's questions, grouped in optional sets.
// Answers stay hidden until the student reveals them, so the list itself
// is a way to test oneself. The Leitner session stays one click away.
export default function CourseRevisionTab() {
  const { course } = useOutletContext()
  const { reload: reloadCourses } = useCourses() // keeps the cardCount right
  const [cards, setCards] = useState(null)
  const [sets, setSets] = useState(null)
  const [stats, setStats] = useState(null)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [filter, setFilter] = useState('all') // 'all' | 'none' | a set id
  const [revealed, setRevealed] = useState(() => new Set())
  const [revealAll, setRevealAll] = useState(false)

  const [editing, setEditing] = useState(null) // a card, or 'new'
  const [removing, setRemoving] = useState(null)
  const [setDialog, setSetDialog] = useState(null) // 'new' or a set to rename
  const [deletingSet, setDeletingSet] = useState(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([listCourseCards(course._id), listCardSets(course._id), getCardStats()])
      .then(([loadedCards, loadedSets, allStats]) => {
        if (cancelled) return
        setCards(loadedCards)
        setSets(loadedSets)
        setStats(allStats.byCourse.find((row) => row.course === course._id) ?? null)
      })
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [course._id, reloadKey])

  function reload() {
    setReloadKey((key) => key + 1)
    reloadCourses()
  }

  function toggle(id) {
    setRevealed((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAll() {
    setRevealAll((all) => !all)
    setRevealed(new Set())
  }

  if (error) {
    return (
      <div className="state-box state-box--error" role="alert">
        <h2>Impossible de charger les questions</h2>
        <p>{error.message}</p>
        <button type="button" className="btn btn-secondary" onClick={() => { setError(null); reload() }}>
          Réessayer
        </button>
      </div>
    )
  }
  if (cards === null || sets === null) {
    return (
      <div className="state-box" role="status">
        <p>Chargement des questions…</p>
      </div>
    )
  }

  const due = stats?.due ?? 0
  const endOfDay = endOfToday()
  const looseCount = cards.filter((card) => !card.cardSet).length
  // A set deleted in another tab: fall back to everything
  const currentSet = sets.find((set) => set._id === filter) ?? null
  const activeFilter = filter === 'all' || filter === 'none' || currentSet ? filter : 'all'
  const shown = cards.filter((card) =>
    activeFilter === 'all' ? true : activeFilter === 'none' ? !card.cardSet : card.cardSet === activeFilter,
  )

  return (
    <>
      <div className="page-header tab-header">
        <h2 className="section-title">Quiz / Q&amp;A</h2>
        <div className="tab-header-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setSetDialog('new')}>
            <FolderPlus size={16} aria-hidden="true" />
            Nouvelle série
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setEditing('new')}>
            <Plus size={16} aria-hidden="true" />
            Nouvelle question
          </button>
          {due > 0 && (
            <Link to={`/courses/${course._id}/review`} className="btn btn-primary">
              <Play size={16} aria-hidden="true" />
              Réviser {due} question{due > 1 ? 's' : ''}
            </Link>
          )}
        </div>
      </div>

      {cards.length === 0 && sets.length === 0 ? (
        <div className="state-box">
          <h2>Aucune question dans ce cours</h2>
          <p>
            Écrivez vos propres questions et leurs réponses, ou, dans la vue
            d’étude, transformez une réponse de l’assistant en question avec
            « Ajouter au quiz ».
          </p>
        </div>
      ) : (
        <>
          {cards.length > 0 && (
            <section className="revision-summary" aria-label="Progression">
              <div className="revision-figures">
                <p>
                  <strong>{stats?.total ?? cards.length}</strong> question{(stats?.total ?? cards.length) > 1 ? 's' : ''}
                </p>
                <p>
                  <strong>{due}</strong> à réviser aujourd’hui
                </p>
                <p>
                  <strong>{stats?.mastered ?? 0}</strong> maîtrisée{stats?.mastered > 1 ? 's' : ''}{' '}
                  <span className="figure-hint">(boîte 4 ou 5)</span>
                </p>
              </div>
              {stats && <BoxBar perBox={stats.perBox} />}
            </section>
          )}

          <div className="quiz-toolbar">
            <div className="set-filters" role="group" aria-label="Filtrer par série">
              <FilterChip active={activeFilter === 'all'} onClick={() => setFilter('all')}>
                Toutes ({cards.length})
              </FilterChip>
              {sets.map((set) => (
                <FilterChip key={set._id} active={activeFilter === set._id} onClick={() => setFilter(set._id)}>
                  {set.title} ({set.cardCount})
                </FilterChip>
              ))}
              {sets.length > 0 && looseCount > 0 && (
                <FilterChip active={activeFilter === 'none'} onClick={() => setFilter('none')}>
                  Sans série ({looseCount})
                </FilterChip>
              )}
            </div>
            {shown.length > 0 && (
              <button type="button" className="btn btn-quiet-neutral btn-sm" onClick={toggleAll} aria-pressed={revealAll}>
                {revealAll ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                {revealAll ? 'Masquer les réponses' : 'Afficher toutes les réponses'}
              </button>
            )}
          </div>

          {currentSet && (
            <div className="set-header">
              <div>
                <h3 className="set-title">{currentSet.title}</h3>
                <p className="set-meta">
                  {ORIGIN_LABEL[currentSet.origin] ?? ORIGIN_LABEL.manual}
                  {currentSet.document && ` · ${currentSet.document.originalName}`}
                </p>
              </div>
              <div className="card-row-actions">
                <button type="button" className="btn btn-quiet-neutral btn-sm" onClick={() => setSetDialog(currentSet)}>
                  <Pencil size={15} aria-hidden="true" />
                  Renommer
                </button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => setDeletingSet(currentSet)}>
                  <Trash2 size={15} aria-hidden="true" />
                  Supprimer la série
                </button>
              </div>
            </div>
          )}

          {shown.length === 0 ? (
            <div className="state-box">
              <p>
                {currentSet
                  ? 'Cette série est vide. Ajoutez-y une question avec « Nouvelle question ».'
                  : 'Aucune question ici.'}
              </p>
            </div>
          ) : (
            <ul className="card-list">
              {shown.map((card) => {
                const isDue = card.dueAt <= endOfDay
                const open = revealAll || revealed.has(card._id)
                const answerId = `answer-${card._id}`
                return (
                  <li key={card._id} className="card-row">
                    <div className="card-row-main">
                      <p className="card-row-front">{card.front}</p>
                      {open && (
                        <p id={answerId} className="card-row-back">
                          {card.back}
                        </p>
                      )}
                      <p className="card-row-meta">
                        Boîte {card.box} ·{' '}
                        {isDue ? (
                          <span className="card-row-due">à réviser</span>
                        ) : (
                          `prochaine révision ${relativeDay(card.dueAt)}`
                        )}
                        {card.lapses > 0 && ` · oubliée ${card.lapses} fois`}
                        {card.document && (
                          <>
                            {' · '}
                            <Link
                              to={`/courses/${course._id}/documents/${card.document._id}${card.page ? `?page=${card.page}` : ''}`}
                            >
                              {card.document.originalName}
                              {card.page && `, p. ${card.page}`}
                            </Link>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="card-row-actions">
                      {!revealAll && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => toggle(card._id)}
                          aria-expanded={open}
                          aria-controls={open ? answerId : undefined}
                        >
                          {open ? 'Masquer' : 'Voir la réponse'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-quiet-neutral btn-sm"
                        onClick={() => setEditing(card)}
                        aria-label={`Modifier « ${card.front} »`}
                      >
                        Modifier
                      </button>
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        onClick={() => setRemoving(card)}
                        aria-label={`Supprimer « ${card.front} »`}
                      >
                        Supprimer
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}

      <CardDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        courseId={course._id}
        card={editing === 'new' ? null : editing}
        sets={sets}
        defaultSetId={currentSet?._id ?? ''}
        onSaved={reload}
      />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="Supprimer cette question ?"
        text={removing ? `« ${removing.front} » et son historique de révision seront supprimés.` : ''}
        onConfirm={async () => {
          await deleteCard(removing._id)
          reload()
        }}
      />
      <CardSetTitleDialog
        open={setDialog !== null}
        onClose={() => setSetDialog(null)}
        courseId={course._id}
        set={setDialog === 'new' ? null : setDialog}
        onSaved={(saved) => {
          if (setDialog === 'new') setFilter(saved._id)
          reload()
        }}
      />
      <CardSetDeleteDialog
        open={deletingSet !== null}
        onClose={() => setDeletingSet(null)}
        set={deletingSet}
        onDeleted={() => {
          setFilter('all')
          reload()
        }}
      />
    </>
  )
}

function FilterChip({ active, onClick, children }) {
  return (
    <button type="button" className="filter-chip" aria-pressed={active} onClick={onClick}>
      {children}
    </button>
  )
}
