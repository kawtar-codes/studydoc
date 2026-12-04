import { request } from './http.js'

export function listDocuments() {
  return request('/documents')
}

export function getDocument(id) {
  return request(`/documents/${id}`)
}
