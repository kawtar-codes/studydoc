import { describe, expect, test } from 'vitest'
import { citedPages, splitPageMarkers, stripPageMarkers } from './pageMarkers.js'

describe('splitPageMarkers', () => {
  test('splits text and page markers', () => {
    expect(splitPageMarkers('Tolérées [Page 12]. Au-delà [Page 3]')).toEqual([
      { text: 'Tolérées ' },
      { page: 12 },
      { text: '. Au-delà ' },
      { page: 3 },
    ])
  })

  test('text without markers stays one part', () => {
    expect(splitPageMarkers('Rien ici')).toEqual([{ text: 'Rien ici' }])
  })

  test('accepts extra spaces, ignores malformed markers', () => {
    expect(splitPageMarkers('[Page  7][page 2][Page x]')).toEqual([
      { page: 7 },
      { text: '[page 2][Page x]' },
    ])
  })
})

test('citedPages: distinct pages in order', () => {
  expect(citedPages('a [Page 4] b [Page 2] c [Page 4]')).toEqual([4, 2])
})

test('stripPageMarkers removes markers and the space before punctuation', () => {
  expect(stripPageMarkers('La date est le 15 janvier [Page 3].')).toBe('La date est le 15 janvier.')
})
