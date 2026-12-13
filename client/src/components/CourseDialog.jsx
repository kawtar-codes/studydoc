import { useState } from 'react'
import { useCourses } from '../courses/useCourses.js'
import { COURSE_COLORS } from '../utils/courseColors.js'
import { COURSE_ICONS } from '../utils/courseIcons.js'
import { toDateInput } from '../utils/dates.js'
import Dialog from './Dialog.jsx'
import './CourseDialog.css'

// Creates a course (no `course` prop) or edits one.
// onSaved(course) receives the saved course.
export default function CourseDialog({ open, onClose, course, onSaved }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={course ? 'Modifier le cours' : 'Nouveau cours'}
    >
      {/* key: a fresh form (fresh state) each time the dialog opens */}
      {open && (
        <CourseForm key={course?._id ?? 'new'} course={course} onClose={onClose} onSaved={onSaved} />
      )}
    </Dialog>
  )
}

function CourseForm({ course, onClose, onSaved }) {
  const { addCourse, editCourse } = useCourses()
  const [name, setName] = useState(course?.name ?? '')
  const [color, setColor] = useState(course?.color ?? 'indigo')
  const [icon, setIcon] = useState(course?.icon ?? 'book')
  const [examDate, setExamDate] = useState(toDateInput(course?.examDate))
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    const fields = { name, color, icon, examDate: examDate || null }
    try {
      const saved = course
        ? await editCourse(course._id, fields)
        : await addCourse(fields)
      onSaved?.(saved)
      onClose()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <form className="form" onSubmit={handleSubmit}>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <label className="field">
        <span className="field-label">Nom du cours</span>
        <input
          className="input"
          required
          maxLength={80}
          autoFocus
          placeholder="Ex. Thermodynamique"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>

      <fieldset className="field color-field">
        <legend className="field-label">Couleur</legend>
        <div className="color-options">
          {COURSE_COLORS.map((option) => (
            <label
              key={option.key}
              className="color-option"
              style={{ '--swatch': `var(--course-${option.key})` }}
            >
              <input
                type="radio"
                name="color"
                value={option.key}
                checked={color === option.key}
                onChange={() => setColor(option.key)}
              />
              <span className="color-swatch" aria-hidden="true" />
              <span className="visually-hidden">{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="field color-field">
        <legend className="field-label">Icône</legend>
        <div className="icon-options" style={{ '--course': `var(--course-${color})` }}>
          {COURSE_ICONS.map(({ key, label, Icon }) => (
            <label key={key} className="icon-option" title={label}>
              <input
                type="radio"
                name="icon"
                value={key}
                checked={icon === key}
                onChange={() => setIcon(key)}
              />
              <span className="icon-swatch" aria-hidden="true">
                <Icon size={18} strokeWidth={1.75} />
              </span>
              <span className="visually-hidden">{label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className="field">
        <span className="field-label">Date de l’examen (facultatif)</span>
        <input
          className="input"
          type="date"
          value={examDate}
          onChange={(event) => setExamDate(event.target.value)}
        />
      </label>

      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
          Annuler
        </button>
        <button type="submit" className="btn btn-primary" disabled={saving || !name.trim()}>
          {saving ? 'Enregistrement…' : course ? 'Enregistrer' : 'Créer le cours'}
        </button>
      </div>
    </form>
  )
}
