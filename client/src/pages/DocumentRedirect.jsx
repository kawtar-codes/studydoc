import { useEffect, useState } from 'react'
import { Navigate, useParams } from 'react-router'
import { getDocument } from '../api/documents.js'
import NotFoundPage from './NotFoundPage.jsx'

// Old links (/documents/:id, before courses existed) still work:
// find the document's course and go to the new address.
export default function DocumentRedirect() {
  const { id } = useParams()
  const [target, setTarget] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    getDocument(id)
      .then((doc) => setTarget(`/courses/${doc.course}/documents/${doc._id}`))
      .catch(() => setFailed(true))
  }, [id])

  if (failed) return <NotFoundPage />
  if (target) return <Navigate to={target} replace />
  return (
    <div className="state-box page" role="status">
      <p>Chargement…</p>
    </div>
  )
}
