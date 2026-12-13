import { createElement } from 'react'
import { iconFor } from '../utils/courseIcons.js'
import './CourseIcon.css'

const PIXELS = { sm: 14, md: 20, lg: 28 }

// The course's icon on a soft tint of its colour. Needs a `--course`
// custom property from a parent (courseStyle).
export default function CourseIcon({ icon, size = 'md' }) {
  return (
    <span className={`course-icon course-icon--${size}`} aria-hidden="true">
      {createElement(iconFor(icon), { size: PIXELS[size], strokeWidth: 1.75 })}
    </span>
  )
}
