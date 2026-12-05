import { Link, Route, Routes } from 'react-router'
import LibraryPage from './pages/LibraryPage.jsx'
import ChatPage from './pages/ChatPage.jsx'

export default function App() {
  return (
    <>
      <header className="app-header">
        <Link to="/" className="app-wordmark">StudyDoc</Link>
      </header>
      <main className="app-main">
        <Routes>
          <Route path="/" element={<LibraryPage />} />
          <Route path="/documents/:id" element={<ChatPage />} />
          <Route
            path="*"
            element={
              <>
                <h1>Page introuvable</h1>
                <p><Link to="/">Retour à la bibliothèque</Link></p>
              </>
            }
          />
        </Routes>
      </main>
    </>
  )
}
