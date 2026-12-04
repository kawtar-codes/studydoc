import { Link } from 'react-router'

export default function LibraryPage() {
  return (
    <>
      <h1>Mes documents</h1>
      <p>La liste des documents arrive à l'étape suivante.</p>
      <p><Link to="/documents/abc123">Ouvrir un document de test</Link></p>
    </>
  )
}
