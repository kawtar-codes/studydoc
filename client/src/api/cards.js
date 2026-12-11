import { request } from './http.js'
import { endOfToday } from '../utils/dates.js'

// "Due today" = due before the end of the student's local day
const before = () => `before=${encodeURIComponent(endOfToday())}`

export function listCourseCards(courseId) {
  return request(`/cards?course=${courseId}`)
}

// Due cards in session order (weakest first). Without courseId: all courses.
export function listDueCards(courseId) {
  const course = courseId ? `&course=${courseId}` : ''
  return request(`/cards?due=1&${before()}${course}`)
}

// { total, due, mastered, byCourse: [{ course, total, due, mastered, perBox, nextDueAt }] }
export function getCardStats() {
  return request(`/cards/stats?${before()}`)
}

// fields: { courseId, front, back, documentId?, page?, messageId? }
export function createCard(fields) {
  return request('/cards', { method: 'POST', json: fields })
}

export function updateCard(id, fields) {
  return request(`/cards/${id}`, { method: 'PATCH', json: fields })
}

export function deleteCard(id) {
  return request(`/cards/${id}`, { method: 'DELETE' })
}

// known: true = "Je savais", false = "Je ne savais pas"
export function reviewCard(id, known) {
  return request(`/cards/${id}/review`, { method: 'POST', json: { known } })
}
