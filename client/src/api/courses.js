import { request } from './http.js'

// Each course comes with documentCount (number of PDFs in it)
export function listCourses() {
  return request('/courses')
}

export function getCourse(id) {
  return request(`/courses/${id}`)
}

// fields: { name, color, examDate: "2027-01-20" | null }
export function createCourse(fields) {
  return request('/courses', { method: 'POST', json: fields })
}

export function updateCourse(id, fields) {
  return request(`/courses/${id}`, { method: 'PATCH', json: fields })
}

// Deletes the course AND its documents, questions, notes and cards
export function deleteCourse(id) {
  return request(`/courses/${id}`, { method: 'DELETE' })
}
