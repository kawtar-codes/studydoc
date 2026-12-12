import { request } from './http.js'

// Without courseId: every document of the student
export function listDocuments(courseId) {
  return request(courseId ? `/documents?course=${courseId}` : '/documents')
}

export function getDocument(id) {
  return request(`/documents/${id}`)
}

// Resolves with the final Document, even when its status is "error".
// The answer only arrives once indexing is finished (up to ~120 s).
export function uploadDocument(file, courseId) {
  const formData = new FormData()
  formData.append('courseId', courseId)
  formData.append('file', file) // 'file' = the field name Multer expects
  return request('/documents', { method: 'POST', formData })
}

// Resolves with null (HTTP 204). Fails with DOCUMENT_NOT_FOUND if already gone.
export function deleteDocument(id) {
  return request(`/documents/${id}`, { method: 'DELETE' })
}
