import { describe, expect, test } from 'vitest'
import { compileCards, compileNote, usableTurns } from './fromConversation.js'

const messages = [
  { _id: 'm1', question: 'C’est quoi TCP ?', answer: 'Un protocole fiable [Page 4].', refused: false, sources: [{ page: 4 }] },
  { _id: 'm2', question: 'Et les vacances ?', answer: 'Je ne trouve pas cette information dans le document.', refused: true, sources: [] },
  { _id: 'm3', question: 'Et  UDP\n?', answer: 'Sans connexion [Page 5].', refused: false, sources: [{ page: 5 }] },
]

describe('fromConversation', () => {
  test('refusals are left out', () => {
    expect(usableTurns(messages).map((m) => m._id)).toEqual(['m1', 'm3'])
  })

  test('a note has one section per question, pages listed once', () => {
    const note = compileNote(messages, 'cours_reseaux.pdf')
    expect(note.title).toBe('Notes : cours_reseaux')
    expect(note.body).toBe(
      '## C’est quoi TCP ?\n\nUn protocole fiable (p. 4).\n\n## Et UDP ?\n\nSans connexion (p. 5).\n\n---\n\nPages du document : p. 4, p. 5.',
    )
    expect(note.messageIds).toEqual(['m1', 'm3'])
  })

  test('cards keep the question, the answer, its page and its message', () => {
    expect(compileCards(messages)).toEqual([
      { key: 'm1', front: 'C’est quoi TCP ?', back: 'Un protocole fiable (p. 4).', page: 4, messageId: 'm1' },
      { key: 'm3', front: 'Et UDP ?', back: 'Sans connexion (p. 5).', page: 5, messageId: 'm3' },
    ])
  })
})
