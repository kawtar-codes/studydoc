import { useState } from 'react'
import { NavLink, Outlet, useNavigate, useParams } from 'react-router'
import { FileText, NotebookPen, MessageCircleQuestion } from 'lucide-react'
import { useCourses } from '../courses/useCourses.js'
import { courseStyle } from '../utils/courseColors.js'
import { countdownLabel, formatExamDate } from '../utils/dates.js'
import CourseDialog from '../components/CourseDialog.jsx'
import CourseIcon from '../components/CourseIcon.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import './CourseLayout.css'

// The course header and its tabs. Each tab is a child route rendered in
// <Outlet>, which receives the course through the outlet context.
export default function CourseLayout() {
  const { courseId } = useParams()
  const { courses, error, removeCourse } = useCourses()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)

  if (error) {
    return (
      <div className="state-box state-box--error page" role="alert">
        <h2>Impossible de charger vos cours</h2>
        <p>{error.message}</p>
      </div>
    )
  }
  if (courses === null) {
    return (
      <div className="state-box page" role="status">
        <p>Chargement du cours…</p>
      </div>
    )
  }

  const course = courses.find((c) => c._id === courseId)
  if (!course) {
    return (
      <div className="state-box page" role="alert">
        <h2>Ce cours n’existe plus</h2>
        <p>Il a peut-être été supprimé.</p>
        <NavLink to="/" className="btn btn-secondary">
          Retour à l’accueil
        </NavLink>
      </div>
    )
  }

  const countdown = countdownLabel(course.examDate)
  const docs = course.documentCount
  const notes = course.noteCount ?? 0
  const cards = course.cardCount ?? 0
  const meta = [
    `${docs} document${docs > 1 ? 's' : ''}`,
    `${notes} note${notes > 1 ? 's' : ''}`,
    `${cards} question${cards > 1 ? 's' : ''}`,
    course.examDate && `Examen ${formatExamDate(course.examDate)}`,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="page course-page" style={courseStyle(course)}>
      <header className="course-header">
        <CourseIcon icon={course.icon} size="lg" />
        <div className="course-header-main">
          <h1 className="course-title">{course.name}</h1>
          <p className="course-meta">
            {meta}
            {countdown && <span className="course-countdown">{countdown}</span>}
          </p>
        </div>
        <div className="course-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>
            Modifier
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setDeleting(true)}>
            Supprimer
          </button>
        </div>
      </header>

      <nav className="tabs" aria-label="Sections du cours">
        <NavLink to="." end className="tab">
          <FileText size={16} aria-hidden="true" />
          Fichiers
        </NavLink>
        <NavLink to="notes" className="tab">
          <NotebookPen size={16} aria-hidden="true" />
          Notes
        </NavLink>
        <NavLink to="revision" className="tab">
          <MessageCircleQuestion size={16} aria-hidden="true" />
          Quiz / Q&amp;A
        </NavLink>
      </nav>

      {/* key: going to another course gives the tab a fresh state, so data
          of the previous course can never show up (or be used) here */}
      <Outlet key={course._id} context={{ course }} />

      <CourseDialog open={editing} onClose={() => setEditing(false)} course={course} />
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Supprimer « ${course.name} » ?`}
        text={`Le cours et tout son contenu seront définitivement supprimés : ${docs} document${docs > 1 ? 's' : ''} et leurs questions, ainsi que les notes et les fiches du cours.`}
        confirmLabel="Supprimer le cours"
        onConfirm={async () => {
          await removeCourse(course._id)
          navigate('/', { replace: true })
        }}
      />
    </div>
  )
}
