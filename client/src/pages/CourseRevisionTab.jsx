import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router'
import { Play, Plus } from 'lucide-react'
import { deleteCard, getCardStats, listCourseCards } from '../api/cards.js'
import BoxBar from '../components/BoxBar.jsx'
import CardDialog from '../components/CardDialog.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { endOfToday, relativeDay } from '../utils/dates.js'
import './CourseRevisionTab.css'

// The "Révision" tab: the course's cards, how they are spread over the
// Leitner boxes, and the button that starts today's session.
export default function CourseRevisionTab() {
  const { course } = useOutletContext()
  const [cards, setCards] = useState(null)
  const [stats, setStats] = useState(null)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [editing, setEditing] = useState(null) // a card, or 'new'
  const [removing, setRemoving] = useState(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([listCourseCards(course._id), getCardStats()])
      .then(([loadedCards, allStats]) => {
        if (cancelled) return
        setCards(loadedCards)
        setStats(allStats.byCourse.find((row) => row.course === course._id) ?? null)
      })
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [course._id, reloadKey])

  const reload = () => setReloadKey((key) => key + 1)

  if (error) {
    return (
      <div className="state-box state-box--error" role="alert">
        <h2>Impossible de charger les fiches</h2>
        <p>{error.message}</p>
      </div>
    )
  }
  if (cards === null) {
    return (
      <div className="state-box" role="status">
        <p>Chargement des fiches…</p>
      </div>
    )
  }

  const due = stats?.due ?? 0
  const endOfDay = endOfToday()

  return (
    <>
      <div className="page-header tab-header">
        <h2 className="section-title">Fiches de révision</h2>
        <div className="tab-header-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setEditing('new')}>
            <Plus size={16} aria-hidden="true" />
            Nouvelle fiche
          </button>
          {due > 0 && (
            <Link to={`/courses/${course._id}/review`} className="btn btn-primary">
              <Play size={16} aria-hidden="true" />
              Réviser {due} fiche{due > 1 ? 's' : ''}
            </Link>
          )}
        </div>
      </div>

      {cards.length === 0 ? (
        <div className="state-box">
          <h2>Aucune fiche dans ce cours</h2>
          <p>
            Dans la vue d’étude, « Créer une fiche » transforme une réponse en
            fiche : la question au recto, la réponse au verso. Vous pouvez aussi
            en écrire une vous-même.
          </p>
        </div>
      ) : (
        <>
          <section className="revision-summary" aria-label="Progression">
            <div className="revision-figures">
              <p>
                <strong>{stats?.total ?? cards.length}</strong> fiches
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

          <ul className="card-list">
            {cards.map((card) => {
              const isDue = card.dueAt <= endOfDay
              return (
                <li key={card._id} className="card-row">
                  <div className="card-row-main">
                    <p className="card-row-front">{card.front}</p>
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
                    <button type="button" className="btn btn-quiet-neutral btn-sm" onClick={() => setEditing(card)}>
                      Modifier
                    </button>
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => setRemoving(card)}>
                      Supprimer
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}

      <CardDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        courseId={course._id}
        card={editing === 'new' ? null : editing}
        onSaved={reload}
      />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="Supprimer cette fiche ?"
        text={removing ? `« ${removing.front} » et son historique de révision seront supprimés.` : ''}
        onConfirm={async () => {
          await deleteCard(removing._id)
          reload()
        }}
      />
    </>
  )
}
