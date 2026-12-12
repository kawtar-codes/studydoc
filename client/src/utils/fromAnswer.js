import { citedPages } from './pageMarkers.js'

const MAX_TITLE = 160

function shorten(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`
}

// The page an answer is mostly about: the first page cited in its text,
// otherwise its best source (the RAG service sorts sources by relevance).
export function mainPage(message) {
  return citedPages(message.answer)[0] ?? message.sources[0]?.page ?? null
}

// A note made from an answer: the question as title, the answer as body,
// with "[Page 3]" written the Markdown-friendly way "(p. 3)".
export function noteFromAnswer(message, documentId, courseId) {
  const body = message.answer.replace(/\[Page\s+(\d+)\]/g, '(p. $1)')
  return {
    courseId,
    title: shorten(message.question.replace(/\s+/g, ' ').trim(), MAX_TITLE),
    body,
    documentId,
    page: mainPage(message),
    messageId: message._id,
  }
}

// A revision card made from an answer: the question on the front, the
// answer on the back (page markers become "(p. 3)").
export function cardFromAnswer(message, documentId, courseId) {
  return {
    courseId,
    front: shorten(message.question.replace(/\s+/g, ' ').trim(), 500),
    back: message.answer.replace(/\[Page\s+(\d+)\]/g, '(p. $1)'),
    documentId,
    page: mainPage(message),
    messageId: message._id,
  }
}
