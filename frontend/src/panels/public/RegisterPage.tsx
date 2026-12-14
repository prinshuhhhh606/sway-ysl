import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const registerSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Enter a valid email address'),
  phone: z.string().optional(),
  city: z.string().optional(),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .regex(/[A-Z]/, 'Include at least one uppercase letter')
    .regex(/[a-z]/, 'Include at least one lowercase letter')
    .regex(/[0-9]/, 'Include at least one number'),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const { register: registerUser } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError('');
    try {
      await registerUser({
        name: values.name,
        email: values.email,
        phone: values.phone,
        password: values.password,
        location: values.city ? { city: values.city, country: 'India' } : undefined,
      });
      navigate('/buyer', { replace: true });
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Registration failed. Please try again.';
      setServerError(message);
    }
  };

  return (
    <div className="mx-auto flex min-h-[80vh] max-w-lg items-center px-4 py-12">
      <div className="market-card w-full p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
            <UserPlus className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-serif-display text-2xl font-bold text-[var(--color-text)]">
              Create your account
            </h1>
            <p className="text-xs text-[var(--color-text-muted)]">
              One unified account to buy, chat, and post ads
            </p>
          </div>
        </div>

        {serverError && (
          <div className="mt-4 rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--color-danger-text)]">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-[var(--color-text)]">
              Full Name
            </label>
            <input
              type="text"
              {...register('name')}
              placeholder="Rahul Sharma"
              className="market-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
            {errors.name && (
              <p className="mt-1 text-xs text-[var(--color-danger-text)]">{errors.name.message}</p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-[var(--color-text)]">Email</label>
              <input
                type="email"
                {...register('email')}
                placeholder="rahul@example.com"
                className="market-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
              {errors.email && (
                <p className="mt-1 text-xs text-[var(--color-danger-text)]">
                  {errors.email.message}
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-[var(--color-text)]">
                Phone (optional)
              </label>
              <input
                type="tel"
                {...register('phone')}
                placeholder="9876543210"
                className="market-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[var(--color-text)]">
              City (optional)
            </label>
            <input
              type="text"
              {...register('city')}
              placeholder="Indore"
              className="market-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[var(--color-text)]">Password</label>
            <input
              type="password"
              {...register('password')}
              placeholder="Min 6 chars, Aa1..."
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
            {isSubmitting ? 'Creating account...' : 'Create Account'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-[var(--color-text-muted)]">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[var(--color-primary)] hover:underline">
            Sign In
          </Link>
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-3 border-t border-[var(--color-border)] pt-4 text-xs">
          <Link to="/rider/register" className="font-semibold text-orange-600 hover:underline">
            Register as Delivery Boy (With Vehicle)
          </Link>
          <span className="text-[var(--color-text-subtle)]">·</span>
          <Link to="/rider/login" className="font-semibold text-orange-600 hover:underline">
            Delivery Partner Login
          </Link>
        </div>
      </div>
    </div>
  );
}
