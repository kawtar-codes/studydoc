// Display helpers: raw values from Express in, French text out.
// Each one returns null when the value is missing, so callers can skip it.

const sizeFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
const dateFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

// \u00A0 = non-breaking space: keeps "2,4 Mo" on one line.
export function formatSize(bytes) {
  if (typeof bytes !== 'number') return null
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))}\u00A0Ko`
  }
  return `${sizeFormat.format(bytes / (1024 * 1024))}\u00A0Mo`
}

export function formatDate(iso) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date)
}

export function formatPages(count) {
  if (!Number.isInteger(count) || count < 1) return null
  return `${count}\u00A0page${count > 1 ? 's' : ''}`
}

// "13 déc." : short date for narrow lists
const shortDateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

export function formatShortDate(iso) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : shortDateFormat.format(date)
}
