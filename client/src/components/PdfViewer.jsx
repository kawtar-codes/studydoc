import './PdfViewer.css'

// Shows the stored PDF with the browser's own PDF viewer.
// "#page=N" is the standard way to ask a PDF viewer for a page.
// `jump` changes on every request to open a page (even the same one again):
// used as the iframe's key, it makes React create a fresh iframe, so the
// viewer really goes to that page instead of ignoring a hash change.
export default function PdfViewer({ documentId, title, page, jump }) {
  const src = `/api/documents/${documentId}/file#page=${page ?? 1}&view=FitH`
  return (
    <div className="pdf-viewer">
      <iframe key={jump} src={src} title={`PDF : ${title}`} className="pdf-frame" />
      <p className="pdf-fallback">
        Le PDF ne s’affiche pas ?{' '}
        <a href={`/api/documents/${documentId}/file`} target="_blank" rel="noreferrer">
          L’ouvrir dans un nouvel onglet
        </a>
      </p>
    </div>
  )
}
