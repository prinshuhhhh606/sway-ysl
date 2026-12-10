import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Crown, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { SwayyslLogo } from '../../components/common/SwayyslLogo';
import { usePageMeta } from '../../utils/usePageMeta';
import { getUserRoles, hasAnyUserRole, hasUserRole } from '../../types/auth.types';

const adminLoginSchema = z.object({
  email: z.string().trim().email('Enter a valid admin email address'),
  password: z.string().min(1, 'Password is required'),
});

type AdminLoginValues = z.infer<typeof adminLoginSchema>;

export function AdminLoginPage({ panelMode = 'admin' }: { panelMode?: 'admin' | 'super-admin' }) {
  const isSuper = panelMode === 'super-admin';

  usePageMeta({
    title: isSuper ? 'Super Admin Login · SWAYYSL' : 'Admin Panel Login · SWAYYSL',
    description: 'Authorized platform governance and moderation sign-in for SWAYYSL administrators.',
  });

  const { user: currentUser, isAuthenticated, login, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState('');

  const routeNotice = (location.state as { notice?: string } | null)?.notice;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AdminLoginValues>({
    resolver: zodResolver(adminLoginSchema),
  });

  const canEnterTargetPanel =
    isAuthenticated &&
    currentUser &&
    (isSuper
      ? hasUserRole(currentUser, 'SUPER_ADMIN')
      : hasAnyUserRole(currentUser, ['ADMIN', 'SUPER_ADMIN']));

  const onSubmit = async (values: AdminLoginValues) => {
    setServerError('');
    try {
      const signedInUser = await login(values);
      if (isSuper) {
        if (hasUserRole(signedInUser, 'SUPER_ADMIN')) {
          navigate('/super-admin', { replace: true });
          return;
        }
        await logout();
        setServerError(
          hasUserRole(signedInUser, 'ADMIN')
            ? 'This account has ADMIN access only. Use Admin Panel Login (/admin/login) or sign in as Super Admin.'
            : 'This account does not have Super Admin privileges.'
        );
        return;
      }

      if (hasAnyUserRole(signedInUser, ['ADMIN', 'SUPER_ADMIN'])) {
        navigate('/admin', { replace: true });
        return;
      }

      await logout();
      setServerError('This account does not have Admin Panel access.');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Login failed. Please check your email and password.';
      setServerError(msg);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900 sm:flex sm:items-center sm:justify-center">
      <div className="mx-auto w-full max-w-md space-y-5">
        <div className="flex items-center justify-between">
          <Link to="/" className="min-w-0">
            <SwayyslLogo variant="customer" />
          </Link>
          <Link
            to="/"
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Marketplace Home
          </Link>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-8">
          {/* Switch tabs between Admin & Super Admin */}
          <div className="mb-6 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            <Link
              to="/admin/login"
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                !isSuper
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Admin Panel
            </Link>
            <Link
              to="/super-admin/login"
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                isSuper
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Crown className="h-3.5 w-3.5 text-amber-600" />
              Super Admin
            </Link>
          </div>

          <div className="flex items-center gap-3 border-b border-slate-100 pb-5">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                isSuper ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'
              }`}
            >
              {isSuper ? <Crown className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-slate-900">
                {isSuper ? 'Super Admin Sign In' : 'Admin Panel Sign In'}
              </h1>
              <p className="text-xs text-slate-500">
                {isSuper
                  ? 'Platform control, admin roles & audit logs'
                  : 'Product moderation, KYC verification, orders & disputes'}
              </p>
            </div>
          </div>

          {canEnterTargetPanel && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
              <span>
                Signed in as <strong>{currentUser.email}</strong> ({getUserRoles(currentUser).join(', ')})
              </span>
              <Link
                to={isSuper ? '/super-admin' : '/admin'}
                className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700"
              >
                Open Panel
              </Link>
            </div>
          )}

          {routeNotice && !serverError && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
              {routeNotice}
            </div>
          )}

          {serverError && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {serverError}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {isSuper ? 'Super Admin Email' : 'Admin Email'}
              </label>
              <input
                type="email"
                {...register('email')}
                placeholder="admin@example.com"
                autoComplete="email"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 focus:outline-none"
              />
              {errors.email && (
                <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
              )}
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700">Password</label>
                <Link to="/forgot-password" className="text-xs font-medium text-emerald-700 hover:underline">
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  {...register('password')}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-10 pl-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password && (
                <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              <Lock className="h-4 w-4" />
              {isSubmitting
                ? 'Verifying credentials...'
                : isSuper
                  ? 'Sign In to Super Admin'
                  : 'Sign In to Admin Panel'}
            </button>
          </form>

          <p className="mt-5 text-center text-xs text-slate-500">
            Regular shopper?{' '}
            <Link to="/login" className="font-semibold text-emerald-700 hover:underline">
              Customer Sign In
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
