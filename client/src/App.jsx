import { Outlet, Route, Routes } from 'react-router'
import { AuthProvider } from './auth/AuthProvider.jsx'
import RequireAuth from './auth/RequireAuth.jsx'
import { CoursesProvider } from './courses/CoursesProvider.jsx'
import AppShell from './components/AppShell.jsx'
import LoginPage from './pages/LoginPage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import TodayPage from './pages/TodayPage.jsx'
import CourseLayout from './pages/CourseLayout.jsx'
import CourseDocumentsTab from './pages/CourseDocumentsTab.jsx'
import CourseNotesTab from './pages/CourseNotesTab.jsx'
import NoteEditorPage from './pages/NoteEditorPage.jsx'
import CourseRevisionTab from './pages/CourseRevisionTab.jsx'
import ReviewPage from './pages/ReviewPage.jsx'
import StudyPage from './pages/StudyPage.jsx'
import DocumentRedirect from './pages/DocumentRedirect.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'

// Private pages share one layout route: the guard and the courses data are
// set up once. Most pages render inside AppShell (the sidebar); the study
// screen has the whole window to itself, to focus on reading.
const privateBase = (
  <RequireAuth>
    <CoursesProvider>
      <Outlet />
    </CoursesProvider>
  </RequireAuth>
)

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route element={privateBase}>
          <Route path="courses/:courseId/documents/:docId" element={<StudyPage />} />
          <Route element={<AppShell />}>
            <Route index element={<TodayPage />} />
            <Route path="courses/:courseId" element={<CourseLayout />}>
              <Route index element={<CourseDocumentsTab />} />
              <Route path="notes" element={<CourseNotesTab />} />
              <Route path="revision" element={<CourseRevisionTab />} />
            </Route>
            <Route path="courses/:courseId/review" element={<ReviewPage />} />
            <Route path="review" element={<ReviewPage />} />
            <Route path="courses/:courseId/notes/:noteId" element={<NoteEditorPage />} />
            <Route path="documents/:id" element={<DocumentRedirect />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
    </AuthProvider>
  )
}
