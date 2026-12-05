import { Link, useParams } from 'react-router'

export default function ChatPage() {
  const { id } = useParams()

  return (
    <>
      <h1>Conversation</h1>
      <p>Identifiant du document : {id}</p>
      <p><Link to="/">Retour à la bibliothèque</Link></p>
    </>
  )
}
