import { Link } from 'react-router'

export default function NotFoundPage() {
  return (
    <div className="state-box page">
      <h2>Page introuvable</h2>
      <p>Cette adresse ne correspond à aucune page de StudyDoc.</p>
      <Link to="/" className="btn btn-secondary">
        Retour à l’accueil
      </Link>
    </div>
  )
}
