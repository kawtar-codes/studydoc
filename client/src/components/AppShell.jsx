import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router'
import { Layers, LogOut, Menu, Plus, Sun, X } from 'lucide-react'
import { getCardStats } from '../api/cards.js'
import { useAuth } from '../auth/useAuth.js'
import { useCourses } from '../courses/useCourses.js'
import { courseStyle } from '../utils/courseColors.js'
import { countdownLabel } from '../utils/dates.js'
import CourseDialog from './CourseDialog.jsx'
import './AppShell.css'

// The frame of every private page: sidebar on the left, page on the right.
// On narrow screens the sidebar becomes a drawer opened by "Menu".
export default function AppShell() {
  const { user, logout } = useAuth()
  const { courses, error } = useCourses()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  // The study view uses the whole width and height: no page padding
  const fullBleed = useMatch('/courses/:courseId/documents/:docId') !== null

  // Number of cards due today, shown next to "Révision". Re-read on every
  // page change (after a session, a new card...): one small aggregate query.
  const { pathname } = useLocation()
  const [dueCount, setDueCount] = useState(0)
  useEffect(() => {
    let cancelled = false
    getCardStats()
      .then((stats) => !cancelled && setDueCount(stats.due))
      .catch(() => {}) // the badge is a hint: no error message for it
    return () => {
      cancelled = true
    }
  }, [pathname])

  // On phones, following any link in the drawer closes it
  function closeMenuOnLink(event) {
    if (event.target.closest('a')) setMenuOpen(false)
  }

  return (
    <div className={`shell${menuOpen ? ' shell--menu-open' : ''}`}>
      <header className="shell-topbar">
        <NavLink to="/" className="app-wordmark">
          StudyDoc
        </NavLink>
        <button
          type="button"
          className="btn btn-quiet-neutral btn-sm"
          aria-expanded={menuOpen}
          aria-controls="sidebar"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
          Menu
        </button>
      </header>

      <nav
        id="sidebar"
        className="sidebar"
        aria-label="Navigation principale"
        onClick={closeMenuOnLink}
      >
        <NavLink to="/" className="app-wordmark sidebar-wordmark">
          StudyDoc
        </NavLink>

        <ul className="nav-list">
          <li>
            <NavLink to="/" end className="nav-link">
              <Sun size={18} aria-hidden="true" />
              Aujourd’hui
            </NavLink>
          </li>
          <li>
            <NavLink to="/review" className="nav-link">
              <Layers size={18} aria-hidden="true" />
              Révision
              {dueCount > 0 && (
                <span className="nav-badge" aria-label={`${dueCount} à réviser`}>
                  {dueCount}
                </span>
              )}
            </NavLink>
          </li>
        </ul>

        <div className="nav-section">
          <h2 className="nav-heading">Mes cours</h2>
          {error && <p className="nav-empty">{error.message}</p>}
          {courses?.length === 0 && (
            <p className="nav-empty">Aucun cours pour l’instant.</p>
          )}
          {courses?.length > 0 && (
            <ul className="nav-list">
              {courses.map((course) => (
                <li key={course._id}>
                  <NavLink
                    to={`/courses/${course._id}`}
                    className="nav-link nav-course"
                    style={courseStyle(course)}
                  >
                    <span className="nav-course-name">{course.name}</span>
                    {course.examDate && (
                      <span className="nav-course-meta">
                        {countdownLabel(course.examDate)}
                      </span>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className="nav-link nav-add"
            onClick={() => {
              setMenuOpen(false)
              setCreating(true)
            }}
          >
            <Plus size={18} aria-hidden="true" />
            Nouveau cours
          </button>
        </div>

        <div className="sidebar-footer">
          <span className="sidebar-user" title={user.email}>
            {user.name}
          </span>
          <button type="button" className="btn btn-quiet-neutral btn-sm" onClick={logout}>
            <LogOut size={16} aria-hidden="true" />
            Se déconnecter
          </button>
        </div>
      </nav>

      <main className={`shell-main${fullBleed ? ' shell-main--full' : ''}`}>
        <Outlet />
      </main>

      <CourseDialog
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(course) => navigate(`/courses/${course._id}`)}
      />
    </div>
  )
}
