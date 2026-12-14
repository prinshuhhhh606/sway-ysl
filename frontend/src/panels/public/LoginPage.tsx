import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { LogIn } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { hasUserRole } from '../../types/auth.types';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState('');
  const routeNotice = (location.state as { notice?: string; from?: { pathname?: string } } | null)?.notice;
  const fromPath = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError('');
    try {
      const user = await login(values);
      if (hasUserRole(user, 'SUPER_ADMIN')) {
        navigate(fromPath?.startsWith('/admin') ? '/admin' : '/super-admin', { replace: true });
      } else if (hasUserRole(user, 'ADMIN')) {
        navigate('/admin', { replace: true });
      } else if (hasUserRole(user, 'BUYER')) {
        navigate('/buyer', { replace: true });
      } else if (hasUserRole(user, 'SELLER')) {
        navigate('/seller', { replace: true });
      } else {
        navigate('/', { replace: true });
      }
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Login failed. Please check your credentials.';
      setServerError(message);
    }
  };

  return (
    <div className="mx-auto flex min-h-[75vh] max-w-md items-center px-4 py-12">
      <div className="market-card w-full p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
            <LogIn className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-serif-display text-2xl font-bold text-[var(--color-text)]">
              Welcome back
            </h1>
            <p className="text-xs text-[var(--color-text-muted)]">
              Sign in to your SWAYYSL account
            </p>
          </div>
        </div>

        {routeNotice && !serverError && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">
            {routeNotice}
          </div>
        )}

        {serverError && (
          <div className="mt-4 rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--color-danger-text)]">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-[var(--color-text)]">Email</label>
            <input
              type="email"
              {...register('email')}
              placeholder="you@example.com"
              className="market-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
            {errors.email && (
              <p className="mt-1 text-xs text-[var(--color-danger-text)]">
                {errors.email.message}
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="block text-sm font-medium text-[var(--color-text)]">
                Password
              </label>
              <Link
                to="/forgot-password"
                className="text-xs font-medium text-[var(--color-primary)] hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <input
              type="password"
              {...register('password')}
              placeholder="••••••••"
              className="market-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
            {errors.password && (
              <p className="mt-1 text-xs text-[var(--color-danger-text)]">
                {errors.password.message}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-primary w-full rounded-full py-2.5 text-sm font-semibold disabled:opacity-60"
          >
            {isSubmitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-[var(--color-text-muted)]">
          Don&apos;t have an account?{' '}
          <Link to="/register" className="font-semibold text-[var(--color-primary)] hover:underline">
            Register
          </Link>
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-3 border-t border-[var(--color-border)] pt-4 text-xs">
          <Link to="/rider/login" className="font-semibold text-orange-600 hover:underline">
            Delivery Boy Login
          </Link>
          <span className="text-[var(--color-text-subtle)]">·</span>
          <Link to="/rider/register" className="font-semibold text-orange-600 hover:underline">
            Register as Delivery Partner
          </Link>
        </div>
      </div>
    </div>
  );
}
