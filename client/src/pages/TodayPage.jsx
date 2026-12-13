import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { MessageSquareText, Play, Plus } from 'lucide-react'
import { useAuth } from '../auth/useAuth.js'
import { useCourses } from '../courses/useCourses.js'
import { getDashboard } from '../api/dashboard.js'
import { courseStyle } from '../utils/courseColors.js'
import { countdownLabel, daysUntil, relativeDay } from '../utils/dates.js'
import CourseIcon from '../components/CourseIcon.jsx'
import CourseDialog from '../components/CourseDialog.jsx'
import WeeklyChart from '../components/WeeklyChart.jsx'
import './TodayPage.css'

const todayFormat = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

// Courses with an upcoming exam first (closest first), then the others
function byExam(a, b) {
  const da = daysUntil(a.examDate)
  const db = daysUntil(b.examDate)
  const ka = da === null || da < 0 ? Infinity : da
  const kb = db === null || db < 0 ? Infinity : db
  return ka - kb || a.name.localeCompare(b.name, 'fr')
}

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`

// The home screen: the student's courses first, then what to do today
// (cards due, resume the last document) and the week's work.
export default function TodayPage() {
  const { user } = useAuth()
  const { courses, error } = useCourses()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const [today] = useState(() => new Date()) // read once, not on every render
  const [dashboard, setDashboard] = useState(null)
  const [dashboardError, setDashboardError] = useState(null)

  useEffect(() => {
    let cancelled = false
    getDashboard()
      .then((data) => !cancelled && setDashboard(data))
      .catch((err) => !cancelled && setDashboardError(err))
    return () => {
      cancelled = true
    }
  }, [])

  const courseOf = (id) => courses?.find((c) => c._id === id)
  const statsOf = (id) => dashboard?.cards.byCourse.find((row) => row.course === id)

  let content
  if (error) {
    content = (
      <div className="state-box state-box--error" role="alert">
        <h2>Impossible de charger vos cours</h2>
        <p>{error.message}</p>
      </div>
    )
  } else if (courses === null) {
    content = (
      <div className="state-box" role="status">
        <p>Chargement…</p>
      </div>
    )
  } else if (courses.length === 0) {
    content = (
      <div className="state-box state-box--welcome">
        <h2>Ajoutez votre premier cours</h2>
        <p>
          Un cours rassemble vos PDF, les questions que vous leur posez, vos
          notes et vos fiches de révision.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          <Plus size={16} aria-hidden="true" />
          Créer un cours
        </button>
      </div>
    )
  } else {
    const due = dashboard?.cards.due ?? 0
    const dueCourses = dashboard?.cards.byCourse.filter((row) => row.due > 0) ?? []
    const resume = dashboard?.resume
    const resumeCourse = resume && courseOf(resume.document.course)

    content = (
      <>
        {dashboardError && (
          <p className="form-error" role="alert">
            Le tableau de bord n’a pas pu être chargé : {dashboardError.message}
          </p>
        )}

        {/* 1. Courses, closest exam first */}
        <section aria-labelledby="courses-title" className="today-section today-courses">
          <h2 id="courses-title" className="section-title">
            Mes cours
          </h2>
          <ul className="course-grid">
            {[...courses].sort(byExam).map((course) => {
              const stats = statsOf(course._id)
              const mastered = stats?.total ? Math.round((stats.mastered / stats.total) * 100) : null
              return (
                <li key={course._id}>
                  <Link to={`/courses/${course._id}`} className="course-card" style={courseStyle(course)}>
                    <span className="course-card-top">
                      <CourseIcon icon={course.icon} />
                      {course.examDate && (
                        <span className="course-card-countdown">{countdownLabel(course.examDate)}</span>
                      )}
                    </span>
                    <span className="course-card-name">{course.name}</span>
                    <span className="course-card-meta">
                      <span>{plural(course.documentCount, 'document')}</span>
                      <span>{plural(course.noteCount ?? 0, 'note')}</span>
                      <span>{plural(course.cardCount ?? 0, 'question')}</span>
                    </span>
                    {stats?.due > 0 && <span className="course-card-due">{stats.due} à réviser</span>}
                    {mastered !== null && (
                      <span className="mastery">
                        <span className="mastery-track" aria-hidden="true">
                          <span style={{ width: `${mastered}%` }} />
                        </span>
                        <span className="mastery-label">{mastered} % maîtrisées</span>
                      </span>
                    )}
                  </Link>
                </li>
              )
            })}
            <li>
              <button type="button" className="course-card course-card--add" onClick={() => setCreating(true)}>
                <Plus size={20} aria-hidden="true" />
                Ajouter un cours
              </button>
            </li>
          </ul>
        </section>

        <div className="today-top">
          {/* 2. Today's revision */}
          <section className="today-panel today-review" aria-labelledby="review-title">
            <h2 id="review-title" className="panel-title">
              À réviser aujourd’hui
            </h2>
            {dashboard === null ? (
              <p className="panel-muted">…</p>
            ) : due > 0 ? (
              <>
                <p className="today-big">
                  {due} <span>fiche{due > 1 ? 's' : ''}</span>
                </p>
                <ul className="due-chips">
                  {dueCourses.map((row) => {
                    const course = courseOf(row.course)
                    return (
                      course && (
                        <li key={row.course} className="course-tag" style={courseStyle(course)}>
                          {course.name} · {row.due}
                        </li>
                      )
                    )
                  })}
                </ul>
                <Link to="/review" className="btn btn-primary">
                  <Play size={16} aria-hidden="true" />
                  Commencer la révision
                </Link>
              </>
            ) : (
              <p className="panel-muted">
                {dashboard.cards.total > 0
                  ? 'Rien à réviser : toutes vos fiches sont à jour.'
                  : 'Pas encore de questions. Dans la vue d’étude, « Ajouter au quiz » transforme une réponse en question de révision.'}
              </p>
            )}
          </section>

          {/* 3. Resume where the student stopped */}
          <section className="today-panel" aria-labelledby="resume-title">
            <h2 id="resume-title" className="panel-title">
              Reprendre
            </h2>
            {dashboard === null ? (
              <p className="panel-muted">…</p>
            ) : resume ? (
              <Link
                to={`/courses/${resume.document.course}/documents/${resume.document._id}`}
                className="resume-link"
                style={courseStyle(resumeCourse)}
              >
                <span className="course-tag">{resumeCourse?.name}</span>
                <span className="resume-doc">{resume.document.originalName}</span>
                <span className="resume-question">
                  <MessageSquareText size={15} aria-hidden="true" />
                  « {resume.question} » · {relativeDay(resume.askedAt, today)}
                </span>
              </Link>
            ) : (
              <p className="panel-muted">
                Ouvrez un document d’un cours et posez-lui une question : vous la
                retrouverez ici.
              </p>
            )}
          </section>
        </div>

        {/* 4. The week's work and the cards to rework */}
        {dashboard && (
          <div className="today-bottom">
            <section className="today-panel" aria-labelledby="activity-title">
              <h2 id="activity-title" className="panel-title">
                Questions posées
              </h2>
              <WeeklyChart weeks={dashboard.questionsPerWeek} now={today} />
            </section>
            <section className="today-panel" aria-labelledby="weak-title">
              <h2 id="weak-title" className="panel-title">
                Fiches à retravailler
              </h2>
              {dashboard.weakCards.length === 0 ? (
                <p className="panel-muted">
                  Les fiches que vous oubliez le plus souvent apparaîtront ici,
                  avec un lien vers leur page.
                </p>
              ) : (
                <ul className="weak-list">
                  {dashboard.weakCards.map((card) => (
                    <li key={card._id} style={courseStyle(courseOf(card.course))}>
                      <span className="weak-front">{card.front}</span>
                      <span className="weak-meta">
                        oubliée {card.lapses} fois
                        {card.document && (
                          <>
                            {' · '}
                            <Link
                              to={`/courses/${card.course}/documents/${card.document._id}${card.page ? `?page=${card.page}` : ''}`}
                            >
                              relire{card.page ? ` p. ${card.page}` : ''}
                            </Link>
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </>
    )
  }

  return (
    <div className="page today-page">
      <header className="today-header">
        <p className="today-date">{todayFormat.format(today)}</p>
        <h1>Bonjour {user.name}</h1>
      </header>
      {content}
      <CourseDialog
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(course) => navigate(`/courses/${course._id}`)}
      />
    </div>
  )
}
