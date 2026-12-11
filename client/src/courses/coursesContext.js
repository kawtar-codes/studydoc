import { createContext } from 'react'

// The student's courses, shared by the sidebar, the Today page and the
// course pages, so a new or renamed course shows up everywhere at once.
export const CoursesContext = createContext(null)
