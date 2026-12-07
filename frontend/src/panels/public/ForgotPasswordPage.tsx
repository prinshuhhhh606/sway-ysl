import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { KeyRound } from 'lucide-react';
import { authApi } from '../../api/auth.api';

const forgotSchema = z.object({
  email: z.string().email('Enter a valid email address'),
});

export function ForgotPasswordPage() {
  const [message, setMessage] = useState('');
  const [devToken, setDevToken] = useState('');
  const [error, setError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof forgotSchema>>({
    resolver: zodResolver(forgotSchema),
  });

  const onSubmit = async (values: z.infer<typeof forgotSchema>) => {
    setError('');
    setMessage('');
    setDevToken('');
    try {
      const res = await authApi.forgotPassword(values.email);
      setMessage(res.data.message);
      if (res.data.data?.resetToken) {
        setDevToken(res.data.data.resetToken);
      }
    } catch {
      setError('Unable to process request right now.');
    }
  };

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md items-center px-4 py-12">
      <div className="market-card w-full p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-serif-display text-2xl font-bold text-[var(--color-text)]">
              Forgot Password
            </h1>
            <p className="text-xs text-[var(--color-text-muted)]">
              Request a password reset token
            </p>
          </div>
        </div>

        {message && (
          <div className="mt-4 rounded-xl border border-[var(--color-success-border)] bg-[var(--color-success-bg)] p-3 text-sm text-[var(--color-success-text)]">
            <p>{message}</p>
            {devToken && (
              <p className="mt-2 break-all text-xs">
                Dev Reset Link:{' '}
                <Link
                  to={`/reset-password?token=${devToken}`}
                  className="font-semibold text-[var(--color-primary)] underline"
                >
                  Reset Password Now
                </Link>
              </p>
            )}
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3 text-sm text-[var(--color-danger-text)]">
            {error}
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

          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-primary w-full rounded-full py-2.5 text-sm font-semibold disabled:opacity-60"
          >
            {isSubmitting ? 'Sending...' : 'Send Reset Link'}
          </button>
        </form>
      </div>
    </div>
  );
}
