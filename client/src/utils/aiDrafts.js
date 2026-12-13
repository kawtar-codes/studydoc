// Turns the AI drafts of Express into what the review screens edit.
// Same page format as the drafts compiled without AI: "(p. 3)".

const MAX_TITLE = 160
const MAX_NOTE = 20000
const MAX_FRONT = 500
const MAX_BACK = 5000

// The AI accepts at most this many turns (CONVERSATION_TOO_LONG beyond)
export const AI_MAX_TURNS = 10
export const QUIZ_COUNTS = [3, 5, 8, 10, 15]

const shorten = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`)
export const pageRefs = (text) =>
  text.replace(/\[Pages?\s+(\d+)\]/gi, '(p. $1)').replace(/\)\s+\(p\. /g, ', p. ').trim()

export function noteFromAi(draft) {
  const pages = [...(draft.citedPages ?? [])].sort((a, b) => a - b)
  const footer = pages.length ? `\n\n---\n\nPages du document : ${pages.map((p) => `p. ${p}`).join(', ')}.` : ''
  return {
    title: shorten(draft.title.trim(), MAX_TITLE),
    body: shorten(pageRefs(draft.body) + footer, MAX_NOTE),
    messageIds: draft.messageIds,
  }
}

export function cardsFromAi(items) {
  return items.map((item, index) => ({
    key: `ai-${index}`,
    front: shorten(pageRefs(item.question), MAX_FRONT),
    back: shorten(pageRefs(item.answer), MAX_BACK),
    page: item.pages?.[0] ?? null,
    basis: item.basis,
  }))
}
