import { splitPageMarkers } from '../utils/pageMarkers.js'
import './ChatTurn.css'

// A page reference the student can click to open the PDF at that page.
// Without onOpenPage (no viewer on screen) it is plain text.
export function PageChip({ page, onOpenPage, children }) {
  if (!onOpenPage) return <span className="page-ref">{children ?? `p. ${page}`}</span>
  return (
    <button
      type="button"
      className="page-ref page-ref--link"
      onClick={() => onOpenPage(page)}
      aria-label={`Ouvrir la page ${page} du PDF`}
    >
      {children ?? `p. ${page}`}
    </button>
  )
}

function AnswerText({ text, onOpenPage }) {
  return splitPageMarkers(text).map((part, index) =>
    part.page ? (
      <PageChip key={index} page={part.page} onOpenPage={onOpenPage} />
    ) : (
      part.text
    ),
  )
}

// One question and its answer. Without `message`, shows the pending answer.
// `actions`: extra buttons under an answer (save as note, make a card).
// `showSources`: display preference only; the sources stay stored either way.
export default function ChatTurn({ question, message, onOpenPage, actions, showSources = true }) {
  const pending = !message

  return (
    <li className="chat-turn">
      <p className="bubble bubble--question">{question}</p>

      {pending ? (
        <p className="bubble bubble--answer bubble--pending" role="status">
          <span className="pending-dots" aria-hidden="true" />
          Recherche dans le document…
        </p>
      ) : (
        <div
          className={`bubble bubble--answer${message.refused ? ' bubble--refused' : ''}`}
        >
          {message.refused && (
            <p className="answer-label">Information introuvable</p>
          )}
          <p className="answer-text">
            <AnswerText text={message.answer} onOpenPage={onOpenPage} />
          </p>

          {showSources && message.sources.length > 0 && (
            <div className="sources">
              <p className="sources-title">Sources</p>
              <ul className="sources-list">
                {message.sources.map((source, index) => (
                  <li key={index} className="source">
                    <PageChip page={source.page} onOpenPage={onOpenPage}>
                      Page&nbsp;{source.page}
                    </PageChip>
                    <span className="source-text">{source.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {actions && <div className="answer-actions">{actions}</div>}
        </div>
      )}
    </li>
  )
}
