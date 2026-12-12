import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Plus } from 'lucide-react'
import { useAuth } from '../auth/useAuth.js'
import { useCourses } from '../courses/useCourses.js'
import { courseStyle } from '../utils/courseColors.js'
import { countdownLabel } from '../utils/dates.js'
import CourseDialog from '../components/CourseDialog.jsx'
import './TodayPage.css'

const todayFormat = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

export default function TodayPage() {
  const { user } = useAuth()
  const { courses, error } = useCourses()
  const [creating, setCreating] = useState(false)
  const navigate = useNavigate()
  const [today] = useState(() => new Date()) // read once, not on every render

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
    content = (
      <section aria-labelledby="courses-title">
        <h2 id="courses-title" className="section-title">
          Mes cours
        </h2>
        <ul className="course-grid">
          {courses.map((course) => (
            <li key={course._id}>
              <Link
                to={`/courses/${course._id}`}
                className="course-card"
                style={courseStyle(course)}
              >
                <span className="course-card-name">{course.name}</span>
                <span className="course-card-meta">
                  {course.documentCount} document{course.documentCount > 1 ? 's' : ''}
                </span>
                {course.examDate && (
                  <span className="course-card-countdown">
                    {countdownLabel(course.examDate)}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </section>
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
