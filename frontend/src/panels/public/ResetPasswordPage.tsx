import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Lock } from 'lucide-react';
import { authApi } from '../../api/auth.api';

const resetSchema = z.object({
  token: z.string().min(10, 'Valid reset token is required'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .regex(/[A-Z]/, 'Include an uppercase letter')
    .regex(/[a-z]/, 'Include a lowercase letter')
    .regex(/[0-9]/, 'Include a number'),
});

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: { token: searchParams.get('token') || '' },
  });

  const onSubmit = async (values: z.infer<typeof resetSchema>) => {
    setError('');
    try {
      await authApi.resetPassword(values);
      setSuccess(true);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Reset failed. Token may be invalid or expired.';
      setError(msg);
    }
  };

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md items-center px-4 py-12">
      <div className="market-card w-full p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-serif-display text-2xl font-bold text-[var(--color-text)]">
              Reset Password
            </h1>
            <p className="text-xs text-[var(--color-text-muted)]">Choose a strong new password</p>
          </div>
        </div>

        {success ? (
          <div className="mt-6 rounded-xl border border-[var(--color-success-border)] bg-[var(--color-success-bg)] p-4 text-sm text-[var(--color-success-text)]">
            Password updated successfully.{' '}
            <Link to="/login" className="font-semibold text-[var(--color-primary)] underline">
              Sign in now
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
            {error && (
              <div className="rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3 text-sm text-[var(--color-danger-text)]">
                {error}
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-[var(--color-text)]">
                Reset Token
              </label>
              <input
                type="text"
                {...register('token')}
                className="market-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
              {errors.token && (
                <p className="mt-1 text-xs text-[var(--color-danger-text)]">
                  {errors.token.message}
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-[var(--color-text)]">
                New Password
              </label>
              <input
                type="password"
                {...register('password')}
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
              {isSubmitting ? 'Updating...' : 'Reset Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
