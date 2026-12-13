// Pure text edits behind the note editor's formatting buttons.
// Each takes the text and the selection, and returns the new text with
// the selection to restore, so the student can keep typing.

// **bold**, *italic*: wraps the selection, or removes the marks if the
// selection is already wrapped. With nothing selected, inserts the marks
// and puts the cursor between them.
export function toggleWrap(text, start, end, mark) {
  const before = text.slice(0, start)
  const selected = text.slice(start, end)
  const after = text.slice(end)
  const len = mark.length
  if (before.endsWith(mark) && after.startsWith(mark)) {
    return {
      text: before.slice(0, -len) + selected + after.slice(len),
      start: start - len,
      end: end - len,
    }
  }
  return {
    text: before + mark + selected + mark + after,
    start: start + len,
    end: end + len,
  }
}

// "## ", "- ", "1. ", "> ": adds the prefix to every line touched by the
// selection, or removes it if all of them already have it.
export function toggleLinePrefix(text, start, end, prefix) {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  let lineEnd = text.indexOf('\n', end > start && text[end - 1] === '\n' ? end - 1 : end)
  if (lineEnd === -1) lineEnd = text.length
  const lines = text.slice(lineStart, lineEnd).split('\n')

  const numbered = prefix === '1. '
  const pattern = numbered ? /^\d+\. / : null
  const has = (line) => (numbered ? pattern.test(line) : line.startsWith(prefix))
  const remove = lines.every(has)

  const changed = lines.map((line, i) => {
    if (remove) return numbered ? line.replace(pattern, '') : line.slice(prefix.length)
    // Headings replace an existing heading level instead of stacking
    const base = prefix.startsWith('#') ? line.replace(/^#{1,6} /, '') : line
    return (numbered ? `${i + 1}. ` : prefix) + base
  })

  const block = changed.join('\n')
  const newText = text.slice(0, lineStart) + block + text.slice(lineEnd)
  return { text: newText, start: lineStart, end: lineStart + block.length }
}

// The editor's formatting actions, by name
export const FORMATS = {
  h2: (t, s, e) => toggleLinePrefix(t, s, e, '## '),
  bold: (t, s, e) => toggleWrap(t, s, e, '**'),
  italic: (t, s, e) => toggleWrap(t, s, e, '*'),
  ul: (t, s, e) => toggleLinePrefix(t, s, e, '- '),
  ol: (t, s, e) => toggleLinePrefix(t, s, e, '1. '),
  quote: (t, s, e) => toggleLinePrefix(t, s, e, '> '),
}

// Applies one action to a textarea, then restores the selection.
// onChange(newText) updates the note like typing does.
export function applyFormat(key, textarea, onChange) {
  const run = FORMATS[key]
  if (!run || !textarea) return
  const { value, selectionStart, selectionEnd } = textarea
  const result = run(value, selectionStart, selectionEnd)
  onChange(result.text)
  // After React has written the new value
  requestAnimationFrame(() => {
    textarea.focus()
    textarea.setSelectionRange(result.start, result.end)
  })
}
