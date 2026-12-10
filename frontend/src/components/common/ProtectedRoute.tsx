import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { PageRouteSkeleton } from './SkeletonLoader';
import {
  hasAnyUserRole,
  hasUserRole,
  isApprovedSellerUser,
  type UserRole,
} from '../../types/auth.types';

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
  requireApprovedSeller?: boolean;
}

export function ProtectedRoute({
  allowedRoles,
  requireApprovedSeller = false,
}: ProtectedRouteProps) {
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

  if (requireApprovedSeller && !isApprovedSellerUser(user)) {
    return (
      <Navigate
        to="/become-seller"
        state={{
          from: location,
          notice:
            user.sellerStatus === 'PENDING_VERIFICATION'
              ? 'Access denied: Your seller application is under review. Seller Dashboard unlocks after admin approval.'
              : user.sellerStatus === 'REJECTED'
                ? 'Access denied: Your seller application was rejected. Review the reason or resubmit below.'
                : user.sellerStatus === 'SUSPENDED' || user.sellerStatus === 'BLOCKED'
                  ? 'Access denied: Your seller account is temporarily suspended.'
                  : 'Apply via Become a Seller and wait for admin approval to access Seller Dashboard.',
        }}
        replace
      />
    );
  }

  if (allowedRoles && !hasAnyUserRole(user, allowedRoles)) {
    const isAdminOnlyRoute =
      location.pathname.startsWith('/super-admin') ||
      location.pathname.startsWith('/admin') ||
      (!allowedRoles.includes('BUYER') && !allowedRoles.includes('SELLER'));

    if (isAdminOnlyRoute) {
      const isSuperRoute =
        location.pathname.startsWith('/super-admin') || !allowedRoles.includes('ADMIN');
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

    if (location.pathname.startsWith('/seller') && !hasUserRole(user, 'SELLER')) {
      return (
        <Navigate
          to="/become-seller"
          state={{
            from: location,
            notice: 'Apply via Become a Seller to access Seller Studio.',
          }}
          replace
        />
      );
    }

    if (hasUserRole(user, 'SUPER_ADMIN')) return <Navigate to="/super-admin" replace />;
    if (hasUserRole(user, 'ADMIN')) return <Navigate to="/admin" replace />;
    if (isApprovedSellerUser(user) && !hasUserRole(user, 'BUYER')) {
      return <Navigate to="/seller" replace />;
    }
    return <Navigate to="/buyer" replace />;
  }

  return <Outlet />;
}
