import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { PageRouteSkeleton } from './SkeletonLoader';
import type { UserRole } from '../../types/auth.types';

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
}

export function ProtectedRoute({ allowedRoles }: ProtectedRouteProps) {
  const { user, isLoading, isAuthenticated } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <PageRouteSkeleton theme={location.pathname.startsWith('/seller') ? 'seller' : 'market'} />
    );
  }

  if (!isAuthenticated || !user) {
    const loginPath = location.pathname.startsWith('/super-admin')
      ? '/super-admin/login'
      : location.pathname.startsWith('/admin')
        ? '/admin/login'
        : location.pathname.startsWith('/seller')
          ? '/seller/login'
          : '/login';
    return <Navigate to={loginPath} state={{ from: location }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    if (!allowedRoles.includes('USER')) {
      const isSuperRoute = location.pathname.startsWith('/super-admin') || !allowedRoles.includes('ADMIN');
      const targetLabel = isSuperRoute ? 'Super Admin Panel' : 'Admin Panel';
      return (
        <Navigate
          to={isSuperRoute ? '/super-admin/login' : '/admin/login'}
          state={{
            from: location,
            notice: `Please sign in with an authorized account to open ${targetLabel}.`,
          }}
          replace
        />
      );
    }
    if (user.role === 'SUPER_ADMIN') return <Navigate to="/super-admin" replace />;
    if (user.role === 'ADMIN') return <Navigate to="/admin" replace />;
    return <Navigate to="/buyer" replace />;
  }

  return <Outlet />;
}
