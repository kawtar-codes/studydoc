import { Bold, Heading2, Italic, List, ListOrdered, Quote } from 'lucide-react'
import { applyFormat } from '../utils/markdownFormat.js'
import './MarkdownToolbar.css'

const ACTIONS = [
  { key: 'h2', label: 'Titre de section', Icon: Heading2 },
  { key: 'bold', label: 'Gras (Ctrl+B)', Icon: Bold },
  { key: 'italic', label: 'Italique (Ctrl+I)', Icon: Italic },
  { key: 'ul', label: 'Liste à puces', Icon: List },
  { key: 'ol', label: 'Liste numérotée', Icon: ListOrdered },
  { key: 'quote', label: 'Citation', Icon: Quote },
]

// Buttons over the note's text: they write the Markdown marks, so the
// student formats without knowing the syntax.
export default function MarkdownToolbar({ textareaRef, onChange }) {
  return (
    <div className="md-toolbar" role="toolbar" aria-label="Mise en forme">
      {ACTIONS.map(({ key, label, Icon }) => (
        <button
          key={key}
          type="button"
          className="md-tool"
          aria-label={label}
          title={label}
          // Keep the textarea's selection: no focus change on press
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => applyFormat(key, textareaRef.current, onChange)}
        >
          <Icon size={16} aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}
