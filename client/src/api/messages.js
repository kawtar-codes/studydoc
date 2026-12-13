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

// AI drafts from the picked turns. Nothing is saved: the student reviews the
// draft first. Takes minutes with the real AI on a PC without GPU, so the
// caller shows a waiting state and can cancel with `signal`.
// Resolves with { title, body, citedPages, messageIds, durationMs }.
export function draftNote(documentId, messageIds, signal) {
  return request(`/documents/${documentId}/note-draft`, {
    method: 'POST',
    json: { messageIds },
    signal,
  })
}

// Resolves with { items: [{ question, answer, pages, basis }], durationMs }.
// May hold fewer than `count` questions: the AI service drops the ones it
// cannot check against the document instead of inventing.
export function draftQuiz(documentId, messageIds, count, signal) {
  return request(`/documents/${documentId}/quiz-draft`, {
    method: 'POST',
    json: { messageIds, count },
    signal,
  })
}
