import { expect, test } from 'vitest'
import { cardFromAnswer, mainPage, noteFromAnswer } from './fromAnswer.js'

const message = {
  _id: 'm1',
  question: '  Quelle est la   différence ? ',
  answer: 'Isotherme : T constante [Page 14]. Adiabatique : Q = 0 [Page 15].',
  sources: [{ page: 15 }, { page: 14 }],
}

test('the main page is the first one cited in the answer', () => {
  expect(mainPage(message)).toBe(14)
  expect(mainPage({ answer: 'Sans marqueur', sources: [{ page: 7 }] })).toBe(7)
  expect(mainPage({ answer: 'Rien', sources: [] })).toBe(null)
})

test('a note keeps the source and rewrites page markers', () => {
  expect(noteFromAnswer(message, 'd1', 'c1')).toEqual({
    courseId: 'c1',
    title: 'Quelle est la différence ?',
    body: 'Isotherme : T constante (p. 14). Adiabatique : Q = 0 (p. 15).',
    documentId: 'd1',
    page: 14,
    messageId: 'm1',
  })
})

test('a card: question on the front, answer on the back', () => {
  const card = cardFromAnswer(message, 'd1', 'c1')
  expect(card.front).toBe('Quelle est la différence ?')
  expect(card.back).toContain('(p. 14)')
  expect(card.page).toBe(14)
})

test('a very long question is shortened for the note title', () => {
  const long = { ...message, question: 'x'.repeat(300) }
  expect(noteFromAnswer(long, 'd1', 'c1').title).toHaveLength(160)
})
