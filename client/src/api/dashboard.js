import { request } from './http.js'
import { endOfToday } from '../utils/dates.js'

// Everything the Today page needs. The browser sends the end of its local
// day and its time zone, so "today" and "this week" are the student's own.
export function getDashboard() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const params = new URLSearchParams({ before: endOfToday(), tz })
  return request(`/dashboard?${params}`)
}
