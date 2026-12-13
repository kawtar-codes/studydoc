import { request } from './http.js'

// Revision sets: named groups of question cards in a course.

export function listCardSets(courseId) {
  return request(`/card-sets?course=${courseId}`)
}

// fields: { courseId, title, documentId?, origin?, cards?: [{ front, back, page?, messageId? }] }
// Saves the set and all its cards at once (nothing is saved if one is invalid).
export function createCardSet(fields) {
  return request('/card-sets', { method: 'POST', json: fields })
}

export function renameCardSet(id, title) {
  return request(`/card-sets/${id}`, { method: 'PATCH', json: { title } })
}

// withCards: true also deletes the set's questions; false keeps them
export function deleteCardSet(id, withCards) {
  return request(`/card-sets/${id}${withCards ? '?cards=delete' : ''}`, { method: 'DELETE' })
}
