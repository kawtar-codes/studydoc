import { useCallback, useEffect, useMemo, useState } from 'react'
import * as coursesApi from '../api/courses.js'
import { CoursesContext } from './coursesContext.js'

const byName = (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' })

export function CoursesProvider({ children }) {
  const [courses, setCourses] = useState(null) // null = loading
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    coursesApi
      .listCourses()
      .then((data) => {
        if (cancelled) return
        setCourses(data)
        setError(null)
      })
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  // Re-reads the list (for example after an upload changed a documentCount)
  const reload = useCallback(() => setReloadKey((key) => key + 1), [])

  const addCourse = useCallback(async (fields) => {
    const course = await coursesApi.createCourse(fields)
    setCourses((previous) => [...(previous ?? []), course].sort(byName))
    return course
  }, [])

  const editCourse = useCallback(async (id, fields) => {
    const course = await coursesApi.updateCourse(id, fields)
    setCourses((previous) =>
      previous.map((c) => (c._id === id ? course : c)).sort(byName),
    )
    return course
  }, [])

  const removeCourse = useCallback(async (id) => {
    await coursesApi.deleteCourse(id)
    setCourses((previous) => previous.filter((c) => c._id !== id))
  }, [])

  const value = useMemo(
    () => ({ courses, error, reload, addCourse, editCourse, removeCourse }),
    [courses, error, reload, addCourse, editCourse, removeCourse],
  )
  return <CoursesContext value={value}>{children}</CoursesContext>
}
