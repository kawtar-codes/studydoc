import { use } from 'react'
import { CoursesContext } from './coursesContext.js'

export function useCourses() {
  return use(CoursesContext)
}
