import './WeeklyChart.css'

const WEEKS = 6
const DAY_MS = 24 * 60 * 60 * 1000
const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

// Monday 00:00 (local) of the week containing `date`
function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d
}

// Questions asked per week, last 6 weeks, one bar per week (weeks without
// questions included, at 0). One series, one colour: no legend needed.
// Each bar has a tooltip (title) and the list is readable as text by
// screen readers.
export default function WeeklyChart({ weeks, now }) {
  const thisMonday = mondayOf(now)
  const byWeek = new Map(weeks.map((w) => [mondayOf(new Date(w.weekStart)).getTime(), w]))
  const series = Array.from({ length: WEEKS }, (_, i) => {
    const start = new Date(thisMonday.getTime() - (WEEKS - 1 - i) * 7 * DAY_MS)
    // getTime of a local Monday can shift by an hour across DST: re-snap it
    const monday = mondayOf(new Date(start.getTime() + 12 * 60 * 60 * 1000))
    const row = byWeek.get(monday.getTime())
    return { monday, questions: row?.questions ?? 0, documents: row?.documents ?? 0 }
  })
  const max = Math.max(1, ...series.map((w) => w.questions))

  return (
    <ol className="week-chart" aria-label="Questions posées par semaine">
      {series.map((week, index) => {
        const current = index === WEEKS - 1
        const label = current ? 'Cette semaine' : `Sem. du ${dayMonth.format(week.monday)}`
        const detail = `${week.questions} question${week.questions > 1 ? 's' : ''}, ${week.documents} document${week.documents > 1 ? 's' : ''}`
        return (
          <li key={week.monday.getTime()} className="week-chart-item" title={`${label} : ${detail}`}>
            <span className="week-chart-plot" aria-hidden="true">
              {current && <span className="week-chart-value">{week.questions}</span>}
              <span
                className={`week-chart-bar${current ? ' week-chart-bar--current' : ''}`}
                style={{ height: week.questions ? `${(week.questions / max) * 100}%` : 0 }}
              />
            </span>
            <span className="week-chart-label">
              {current ? 'Cette sem.' : dayMonth.format(week.monday)}
            </span>
            <span className="visually-hidden">
              {label} : {detail}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
