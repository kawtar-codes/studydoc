import { request } from './http.js'

// The whole conversation of a document, oldest first.
// Resolves with an array ([] = nobody asked anything yet).
export function listMessages(documentId) {
  return request(`/documents/${documentId}/messages`)
}

// Resolves with the stored Message, including a refusal (refused: true).
// Takes about 5 to 25 s with the real RAG service: the caller shows a loading state.
// Fails with an ApiError (EMPTY_QUESTION, LLM_UNAVAILABLE, DOCUMENT_NOT_READY, ...).
// A failed question is never stored by Express.
export function askQuestion(documentId, question) {
  return request(`/documents/${documentId}/messages`, {
    method: 'POST',
    json: { question },
  })
}
