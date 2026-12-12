import { expect, test } from 'vitest'
import { countdownLabel, daysUntil, endOfToday, toDateInput } from './dates.js'

const now = new Date(2027, 0, 10, 22, 30) // 10 January 2027, 22:30 local

test('days are counted in local calendar days', () => {
  expect(daysUntil('2027-01-11T00:00:00.000Z', now)).toBe(1)
  expect(daysUntil('2027-01-10T00:00:00.000Z', now)).toBe(0)
  expect(daysUntil('2027-01-20T00:00:00.000Z', now)).toBe(10)
  expect(daysUntil(null, now)).toBe(null)
})

test('countdown labels', () => {
  expect(countdownLabel('2027-01-20T00:00:00.000Z', now)).toBe('J-10')
  expect(countdownLabel('2027-01-11T00:00:00.000Z', now)).toBe('Examen demain')
  expect(countdownLabel('2027-01-10T00:00:00.000Z', now)).toBe('Examen aujourd’hui')
  expect(countdownLabel('2027-01-01T00:00:00.000Z', now)).toBe('Examen passé')
})

test('end of today is the last millisecond of the local day', () => {
  const end = new Date(endOfToday(now))
  expect(end.getDate()).toBe(10)
  expect(end.getHours()).toBe(23)
  expect(new Date(end.getTime() + 1).getDate()).toBe(11)
})

test('toDateInput keeps only the day', () => {
  expect(toDateInput('2027-01-20T00:00:00.000Z')).toBe('2027-01-20')
  expect(toDateInput(null)).toBe('')
})
