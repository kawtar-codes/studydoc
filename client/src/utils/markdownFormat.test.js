import { describe, expect, test } from 'vitest'
import { toggleLinePrefix, toggleWrap } from './markdownFormat.js'

describe('toggleWrap', () => {
  test('wraps the selection and keeps it selected', () => {
    expect(toggleWrap('un mot ici', 3, 6, '**')).toEqual({ text: 'un **mot** ici', start: 5, end: 8 })
  })
  test('removes the marks when already wrapped', () => {
    expect(toggleWrap('un **mot** ici', 5, 8, '**')).toEqual({ text: 'un mot ici', start: 3, end: 6 })
  })
  test('with no selection, puts the cursor between the marks', () => {
    expect(toggleWrap('ab', 1, 1, '*')).toEqual({ text: 'a**b', start: 2, end: 2 })
  })
})

describe('toggleLinePrefix', () => {
  test('prefixes every selected line', () => {
    const r = toggleLinePrefix('a\nb\nc', 0, 3, '- ')
    expect(r.text).toBe('- a\n- b\nc')
  })
  test('removes the prefix when all lines have it', () => {
    expect(toggleLinePrefix('- a\n- b', 0, 7, '- ').text).toBe('a\nb')
  })
  test('numbers lines in order', () => {
    expect(toggleLinePrefix('a\nb', 0, 3, '1. ').text).toBe('1. a\n2. b')
    expect(toggleLinePrefix('1. a\n2. b', 0, 9, '1. ').text).toBe('a\nb')
  })
  test('a heading replaces another heading level', () => {
    expect(toggleLinePrefix('### Titre', 2, 2, '## ').text).toBe('## Titre')
  })
  test('works on the line holding the cursor', () => {
    expect(toggleLinePrefix('x\ncitation\ny', 4, 4, '> ').text).toBe('x\n> citation\ny')
  })
})
