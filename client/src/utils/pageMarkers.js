// The RAG service cites pages as "[Page 12]" inside the answer text.
// splitPageMarkers("… tolérées [Page 12]. Au-delà …") returns
//   [{ text: "… tolérées " }, { page: 12 }, { text: ". Au-delà …" }]
// so React can render the markers as clickable chips.
const PAGE_MARKER = /\[Page\s+(\d+)\]/g

export function splitPageMarkers(text) {
  const parts = []
  let last = 0
  for (const match of text.matchAll(PAGE_MARKER)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) })
    parts.push({ page: Number(match[1]) })
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}

// The answer without its markers, e.g. for the back of a revision card
export function stripPageMarkers(text) {
  return text.replace(PAGE_MARKER, '').replace(/\s+([.,;:!?])/g, '$1').replace(/\s{2,}/g, ' ').trim()
}

// Distinct cited pages, in order of appearance
export function citedPages(text) {
  return [...new Set(splitPageMarkers(text).filter((p) => p.page).map((p) => p.page))]
}
