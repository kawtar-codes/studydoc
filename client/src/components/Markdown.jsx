import ReactMarkdown from 'react-markdown'
import './Markdown.css'

// Shows a note's Markdown as formatted text. react-markdown builds React
// elements, never raw HTML: a "<script>" typed in a note stays plain text.
export default function Markdown({ children }) {
  return (
    <div className="prose">
      <ReactMarkdown>{children}</ReactMarkdown>
    </div>
  )
}
