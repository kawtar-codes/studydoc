// Exam dates come from Express as "2027-01-20T00:00:00.000Z": only the day
// matters. Days are counted in the student's own calendar, not in UTC.

const MS_PER_DAY = 24 * 60 * 60 * 1000

function localDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

// The stored day ("2027-01-20") as a local date, whatever the time zone
export function examDay(iso) {
  if (!iso) return null
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}

// Whole days from today to the exam (0 = today, negative = past)
export function daysUntil(iso, now = new Date()) {
  const day = examDay(iso)
  if (!day) return null
  return Math.round((day - localDay(now)) / MS_PER_DAY)
}

// "J-41", "Demain", "Aujourd'hui", "Passé"
export function countdownLabel(iso, now = new Date()) {
  const days = daysUntil(iso, now)
  if (days === null) return null
  if (days < 0) return 'Examen passé'
  if (days === 0) return 'Examen aujourd’hui'
  if (days === 1) return 'Examen demain'
  return `J-${days}`
}

const longDate = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

export function formatExamDate(iso) {
  const day = examDay(iso)
  return day ? longDate.format(day) : null
}

// "2027-01-20T00:00:00.000Z" → "2027-01-20" for <input type="date">
export function toDateInput(iso) {
  return iso ? iso.slice(0, 10) : ''
}

// End of the student's local day, as an ISO string: "due today" means
// due before this instant (used by the revision cards).
export function endOfToday(now = new Date()) {
  const end = localDay(now)
  end.setDate(end.getDate() + 1)
  return new Date(end.getTime() - 1).toISOString()
}

const relative = new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' })

// "aujourd'hui", "demain", "dans 3 jours", "hier"
export function relativeDay(iso, now = new Date()) {
  const days = Math.round((localDay(new Date(iso)) - localDay(now)) / MS_PER_DAY)
  return relative.format(days, 'day')
}
