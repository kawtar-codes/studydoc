import { Link, Route, Routes } from 'react-router'
import { AuthProvider } from './auth/AuthProvider.jsx'
import RequireAuth from './auth/RequireAuth.jsx'
import { useAuth } from './auth/useAuth.js'
import LibraryPage from './pages/LibraryPage.jsx'
import ChatPage from './pages/ChatPage.jsx'
import LoginPage from './pages/LoginPage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'

function PrivateLayout({ children }) {
  const { user, logout } = useAuth()
  return (
    <>
      <header className="app-header">
        <Link to="/" className="app-wordmark">StudyDoc</Link>
        <div className="app-user">
          <span>{user.name}</span>
          <button type="button" className="btn btn-quiet btn-sm" onClick={logout}>
            Se déconnecter
          </button>
        </div>
      </header>
      <main className="app-main">{children}</main>
    </>
  )
}

const privatePage = (page) => (
  <RequireAuth>
    <PrivateLayout>{page}</PrivateLayout>
  </RequireAuth>
)

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/" element={privatePage(<LibraryPage />)} />
        <Route path="/documents/:id" element={privatePage(<ChatPage />)} />
        <Route path="*" element={privatePage(<NotFoundPage />)} />
      </Routes>
    </AuthProvider>
  )
}
