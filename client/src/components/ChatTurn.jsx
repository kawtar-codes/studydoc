import './ChatTurn.css'

// Splits "… tolérées [Page 12]. Au-delà …" into text and page markers,
// so markers can be styled. The capture group keeps the markers in the result.
const PAGE_MARKER = /(\[Page\s+\d+\])/g

function AnswerText({ text }) {
  return text.split(PAGE_MARKER).map((part, index) =>
    // Odd indexes are the captured markers.
    index % 2 === 1 ? (
      <span key={index} className="page-ref">
        {part.slice(1, -1)}
      </span>
    ) : (
      part
    ),
  )
}

// One question and its answer. Without `message`, shows the pending answer.
export default function ChatTurn({ question, message }) {
  const pending = !message

  return (
    <li className="chat-turn">
      <p className="bubble bubble--question">{question}</p>

      {pending ? (
        <p className="bubble bubble--answer bubble--pending" role="status">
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
            <AnswerText text={message.answer} />
          </p>

          {message.sources.length > 0 && (
            <div className="sources">
              <p className="sources-title">Sources</p>
              <ul className="sources-list">
                {message.sources.map((source, index) => (
                  <li key={index} className="source">
                    <span className="source-page">Page&nbsp;{source.page}</span>
                    <span className="source-text">{source.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </li>
  )
}
