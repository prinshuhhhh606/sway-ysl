import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { deliveryApi } from '../../api/delivery.api';
import { useAuth } from '../../context/AuthContext';
import { SwayyslLogo } from '../../components/common/SwayyslLogo';
import { prefetchRoute } from '../../utils/routeLoaders';

const sellerLoginSchema = z.object({
  identifier: z.string().trim().min(3, 'Enter your email address or mobile number'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional(),
});

type LoginValues = z.infer<typeof sellerLoginSchema>;

export function SellerLoginPage() {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState('');
  const [requires2fa, setRequires2fa] = useState(false);
  const [totpCode, setTotpCode] = useState('');

  useEffect(() => {
    prefetchRoute('/seller');
    prefetchRoute('/seller/deliveries');
    prefetchRoute('/seller/orders');
  }, []);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(sellerLoginSchema),
    defaultValues: { rememberMe: true },
  });

  const onSubmit = async (values: LoginValues) => {
    setServerError('');
    try {
      const res = await sellerApi.loginSeller({
        identifier: values.identifier,
        password: values.password,
        rememberMe: Boolean(values.rememberMe),
        ...(requires2fa && totpCode ? { totpCode } : {}),
      });
      if (res.data.data.requires2fa) {
        setRequires2fa(true);
        return;
      }
      setSession(res.data.data.user, res.data.data.accessToken);
      const nextRoute =
        res.data.data.user?.activePanel === 'SELLER'
          ? '/seller'
          : res.data.data.sellerApproval?.approvalStatus &&
              res.data.data.sellerApproval.approvalStatus !== 'APPROVED'
            ? '/become-seller'
            : '/buyer';
      if (nextRoute === '/seller') {
        prefetchRoute('/seller');
        void sellerApi.getDashboard().catch(() => {});
        void deliveryApi
          .getSellerDeliveryDashboard({ tab: 'AWAITING_ASSIGNMENT', page: 1, limit: 12 })
          .catch(() => {});
      }
      navigate(nextRoute, { replace: true });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Login failed. Please verify your credentials.';
      setServerError(msg);
    }
  };

  return (
    <div className="seller-theme flex min-h-screen flex-col justify-center px-4 py-12">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Link to="/">
            <SwayyslLogo variant="seller" />
          </Link>
          <Link to="/" className="text-sm font-semibold text-slate-600 hover:text-orange-600">
            Marketplace Home
          </Link>
        </div>

        <div className="seller-card p-8">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-orange-50 text-orange-600">
              <LogIn className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">Seller Studio Sign In</h1>
              <p className="text-xs text-slate-500">Manage ads, messages, orders &amp; earnings</p>
            </div>
          </div>

          {serverError && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {serverError}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
            <div>
              <label className="block text-sm font-semibold text-gray-800">
                Email or Mobile Number
              </label>
              <input
                type="text"
                {...register('identifier')}
                placeholder="rohan@business.in or 9826012345"
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
              {errors.identifier && (
                <p className="mt-1 text-xs text-red-600">{errors.identifier.message}</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="block text-sm font-semibold text-gray-800">Password</label>
                <Link
                  to="/seller/forgot-password"
                  className="text-xs font-semibold text-orange-600 hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative mt-1">
                <input
                  type={showPassword ? 'text' : 'password'}
                  {...register('password')}
                  placeholder="••••••••"
                  className="seller-input w-full rounded-xl py-2.5 pr-10 pl-3.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label="Toggle password visibility"
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-gray-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password && (
                <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>
              )}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                {...register('rememberMe')}
                className="h-4 w-4 accent-orange-600"
              />
              <span>Remember me on this device</span>
            </label>

            {requires2fa && (
              <div>
                <label className="block text-sm font-semibold text-gray-800">
                  2FA Authenticator Code (6 digits)
                </label>
                <input
                  type="text"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  required
                  placeholder="Enter 6-digit TOTP code"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm font-mono"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="seller-btn-primary w-full rounded-xl py-3 text-sm font-bold disabled:opacity-60"
            >
              {isSubmitting
                ? 'Signing in...'
                : requires2fa
                  ? 'Verify 2FA & Sign In'
                  : 'Sign In to Seller Dashboard'}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-500">
            New to SWAYYSL Seller Studio?{' '}
            <Link to="/seller/register" className="font-semibold text-orange-600 hover:underline">
              Create Seller Account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
