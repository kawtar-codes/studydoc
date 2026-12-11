import { request } from './http.js'

// Each note comes with document: { _id, originalName } | null and page
export function listNotes(courseId) {
  return request(`/notes?course=${courseId}`)
}

export function getNote(id) {
  return request(`/notes/${id}`)
}

// fields: { courseId, title, body?, documentId?, page?, messageId? }
export function createNote(fields) {
  return request('/notes', { method: 'POST', json: fields })
}

// fields: { title?, body? }
export function updateNote(id, fields) {
  return request(`/notes/${id}`, { method: 'PATCH', json: fields })
}

export function deleteNote(id) {
  return request(`/notes/${id}`, { method: 'DELETE' })
}
