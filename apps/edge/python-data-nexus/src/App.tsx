import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import useAuthStore from './auth/authStore';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import CoursesPage from './pages/CoursesPage';
import TaskDetailPage from './pages/TaskDetailPage';
import CommunityPage from './pages/CommunityPage';
import KnowledgeGraphPage from './pages/KnowledgeGraphPage';
import AiTutorPage from './pages/AiTutorPage';
import CommandPalette from './components/CommandPalette';

function AuthGuard({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return isAuthenticated ? <>{children}</> : <Navigate to="/login" replace />;
}

export default function App() {
  const init = useAuthStore((s) => s._init);

  useEffect(() => { init(); }, [init]);

  return (
    <BrowserRouter>
      <CommandPalette />
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/dashboard" element={<AuthGuard><DashboardPage /></AuthGuard>} />
        <Route path="/courses" element={<AuthGuard><CoursesPage /></AuthGuard>} />
        <Route path="/tasks/:id" element={<AuthGuard><TaskDetailPage /></AuthGuard>} />
        <Route path="/community" element={<AuthGuard><CommunityPage /></AuthGuard>} />
        <Route path="/knowledge-graph" element={<AuthGuard><KnowledgeGraphPage /></AuthGuard>} />
        <Route path="/ai-tutor" element={<AuthGuard><AiTutorPage /></AuthGuard>} />
        <Route path="*" element={<div className="p-8 text-center">404 — 页面不存在</div>} />
      </Routes>
    </BrowserRouter>
  );
}
