import { useState } from 'react'
import './QuestionForm.css'

const MAX_LENGTH = 1000 // same limit as Express and the RAG service

// onSubmit(question) is provided by the page. It must resolve with true when
// the question was answered (the text is cleared) and false when it failed
// (the text is kept so the student can try again without retyping).
export default function QuestionForm({ onSubmit, disabled }) {
  const [text, setText] = useState('')
  const trimmed = text.trim()
  const canSend = trimmed.length > 0 && !disabled

  async function send() {
    if (!canSend) return
    const ok = await onSubmit(trimmed)
    if (ok) setText('')
  }

  function handleSubmit(event) {
    event.preventDefault() // no page reload: React handles the form
    send()
  }

  // Enter sends, Shift+Enter adds a new line. isComposing: the student is
  // still typing an accented character with an input method, so wait.
  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      send()
    }
  }

  return (
    <form className="question-form" onSubmit={handleSubmit}>
      <textarea
        className="question-input"
        rows={3}
        maxLength={MAX_LENGTH}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Posez une question sur ce document…"
        aria-label="Votre question"
      />
      <div className="question-footer">
        <span className="question-hint">
          Entrée pour envoyer, Maj+Entrée pour aller à la ligne ·{' '}
          <span aria-live="polite">
            {text.length}&nbsp;/&nbsp;{MAX_LENGTH}
          </span>
        </span>
        <button type="submit" className="btn btn-primary" disabled={!canSend}>
          {disabled ? 'Envoi…' : 'Envoyer'}
        </button>
      </div>
    </form>
  )
}
