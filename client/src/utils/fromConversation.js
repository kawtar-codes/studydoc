import { mainPage } from './fromAnswer.js'

// Drafts made from a whole conversation WITHOUT the AI: the turns the
// student picked, put in order. Nothing is invented or summarised here;
// the student edits the draft before saving it.

const MAX_TITLE = 160
const MAX_NOTE = 20000
const MAX_FRONT = 500
const MAX_BACK = 5000

const oneLine = (text) => text.replace(/\s+/g, ' ').trim()
const shorten = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`)
// "[Page 3]" reads better as "(p. 3)" in a note or on a card
const withPageRefs = (answer) => answer.replace(/\[Page\s+(\d+)\]/g, '(p. $1)').trim()

// Turns worth keeping: answered, not refused
export const usableTurns = (messages) => messages.filter((m) => !m.refused && m.answer?.trim())

// A note: one section per question, its answer below, then the pages used.
export function compileNote(messages, documentName) {
  const turns = usableTurns(messages)
  const pages = [...new Set(turns.flatMap((m) => [mainPage(m)].filter(Boolean)))].sort((a, b) => a - b)
  const sections = turns.map((m) => `## ${oneLine(m.question)}\n\n${withPageRefs(m.answer)}`)
  const footer = pages.length ? `\n\n---\n\nPages du document : ${pages.map((p) => `p. ${p}`).join(', ')}.` : ''
  return {
    title: shorten(`Notes : ${documentName.replace(/\.pdf$/i, '')}`, MAX_TITLE),
    body: shorten(sections.join('\n\n') + footer, MAX_NOTE),
    messageIds: turns.map((m) => m._id),
  }
}

// A revision set: one question per turn, the answer on the back.
export function compileCards(messages) {
  return usableTurns(messages).map((m) => ({
    key: m._id,
    front: shorten(oneLine(m.question), MAX_FRONT),
    back: shorten(withPageRefs(m.answer), MAX_BACK),
    page: mainPage(m),
    messageId: m._id,
  }))
}
