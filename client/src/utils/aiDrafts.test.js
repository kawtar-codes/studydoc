import { describe, expect, it } from 'vitest'
import { cardsFromAi, noteFromAi, pageRefs } from './aiDrafts.js'

describe('aiDrafts', () => {
  it('writes page citations like the compiled drafts', () => {
    expect(pageRefs('5 ouvrages [Page 2].')).toBe('5 ouvrages (p. 2).')
    expect(pageRefs('A [Page 2] [Page 4].')).toBe('A (p. 2, p. 4).')
  })

  it('builds a note with the cited pages at the end', () => {
    const note = noteFromAi({ title: ' Emprunts ', body: '## Livres\n- 5 [Page 2].', citedPages: [4, 2], messageIds: ['a'] })
    expect(note.title).toBe('Emprunts')
    expect(note.body).toBe('## Livres\n- 5 (p. 2).\n\n---\n\nPages du document : p. 2, p. 4.')
    expect(note.messageIds).toEqual(['a'])
    expect(noteFromAi({ title: 'T', body: 'B', citedPages: [] }).body).toBe('B')
  })

  it('builds cards with their first page and basis', () => {
    const [card] = cardsFromAi([{ question: 'Q ?', answer: 'R [Page 3].', pages: [3, 5], basis: 'document' }])
    expect(card).toEqual({ key: 'ai-0', front: 'Q ?', back: 'R (p. 3).', page: 3, basis: 'document' })
    expect(cardsFromAi([{ question: 'Q', answer: 'R', pages: [] }])[0].page).toBeNull()
  })
})
