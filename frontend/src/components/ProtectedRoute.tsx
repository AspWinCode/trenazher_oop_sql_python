import { Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import { taskLoginHref } from '../services/taskAccess';

export default function ProtectedRoute({ children, requireAdmin = false }: { children: React.ReactNode; requireAdmin?: boolean }) {
  const { token, user } = useAuthStore();
  const location = useLocation();
  if (!token || !user) return <Navigate to={taskLoginHref(location.pathname + location.search)} replace />;
  if (requireAdmin && user.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}
