import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { useAuth } from '../../context/AuthContext';
import { isApprovedSellerUser } from '../../types/auth.types';
import { SwayyslLogo } from '../../components/common/SwayyslLogo';
import { RoleSwitcher } from '../../components/common/RoleSwitcher';
import { compressImageFile } from '../../utils/imageCompressor';

const sellerRegisterSchema = z
  .object({
    name: z.string().trim().min(2, 'Full name must be at least 2 characters'),
    email: z.string().trim().email('Enter a valid email address'),
    phone: z
      .string()
      .trim()
      .regex(/^[0-9+\-\s]{10,15}$/, 'Enter a valid 10-digit mobile number'),
    storeName: z.string().trim().max(120).optional(),
    businessType: z
      .enum(['INDIVIDUAL', 'PROPRIETORSHIP', 'PARTNERSHIP', 'LLP', 'PRIVATE_LIMITED'])
      .optional(),
    businessAddressLine: z.string().trim().max(240).optional(),
    city: z.string().trim().min(2, 'City is required'),
    state: z.string().trim().min(2, 'State is required'),
    pincode: z.string().trim().regex(/^[0-9]{6}$/, 'Enter a valid 6-digit PIN code'),
    password: z
      .string()
      .min(6, 'Minimum 6 characters')
      .regex(/[A-Z]/, 'Include at least 1 uppercase letter')
      .regex(/[a-z]/, 'Include at least 1 lowercase letter')
      .regex(/[0-9]/, 'Include at least 1 number'),
    confirmPassword: z.string().min(1, 'Please confirm your password'),
    acceptTerms: z.boolean().refine((v) => v === true, {
      message: 'Please accept the Terms and Conditions',
    }),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type FormValues = z.infer<typeof sellerRegisterSchema>;

function getPasswordStrength(password: string) {
  let score = 0;
  if (password.length >= 6) score += 1;
  if (password.length >= 10) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;

  if (!password) return { score: 0, label: 'Enter password', color: 'bg-slate-200' };
  if (score <= 2) return { score: 2, label: 'Weak', color: 'bg-red-500' };
  if (score === 3) return { score: 3, label: 'Fair', color: 'bg-amber-500' };
  if (score === 4) return { score: 4, label: 'Good', color: 'bg-orange-500' };
  return { score: 5, label: 'Strong', color: 'bg-emerald-500' };
}

export function SellerRegisterPage() {
  const { user, isAuthenticated, setSession, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState('');
  const [serverError, setServerError] = useState('');

  // Unified existing-user onboarding state
  const [onboardPhone, setOnboardPhone] = useState(() => user?.phone || '');
  const [onboardBusiness, setOnboardBusiness] = useState('');
  const [onboardBusinessType, setOnboardBusinessType] = useState<
    'INDIVIDUAL' | 'PROPRIETORSHIP' | 'PARTNERSHIP' | 'LLP' | 'PRIVATE_LIMITED'
  >('INDIVIDUAL');
  const [onboardAddress, setOnboardAddress] = useState('');
  const [onboardCity, setOnboardCity] = useState(() => user?.location?.city || 'Indore');
  const [onboardState, setOnboardState] = useState(() => user?.location?.state || 'Madhya Pradesh');
  const [onboardPin, setOnboardPin] = useState(() => user?.location?.pincode || '');
  const [onboardTerms, setOnboardTerms] = useState(false);
  const [onboardSubmitting, setOnboardSubmitting] = useState(false);

  // OTP Step state
  const [otpStepEmail, setOtpStepEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [devOtpHint, setDevOtpHint] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpSuccess, setOtpSuccess] = useState('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(sellerRegisterSchema),
    defaultValues: { acceptTerms: false },
  });

  const passwordVal = watch('password', '');
  const strength = getPasswordStrength(passwordVal);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setAvatarFile(compressed);
      setAvatarPreview(URL.createObjectURL(compressed));
      setServerError('');
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Invalid profile image');
    }
  };

  const onSubmit = async (values: FormValues) => {
    setServerError('');
    try {
      const res = await sellerApi.registerSeller({
        name: values.name,
        email: values.email,
        phone: values.phone,
        password: values.password,
        confirmPassword: values.confirmPassword,
        city: values.city,
        state: values.state,
        pincode: values.pincode,
        storeName: values.storeName?.trim() || undefined,
        businessName: values.storeName?.trim() || undefined,
        businessType: values.businessType || 'INDIVIDUAL',
        businessAddress: values.businessAddressLine
          ? {
              line1: values.businessAddressLine.trim(),
              city: values.city,
              state: values.state,
              pincode: values.pincode,
              country: 'India',
            }
          : undefined,
        acceptTerms: true,
      });
      const { user, accessToken, devEmailOtp } = res.data.data;
      setSession(user, accessToken);

      if (avatarFile) {
        await sellerApi.uploadAvatar(avatarFile).catch(() => null);
        await refreshUser().catch(() => null);
      }

      setOtpStepEmail(values.email);
      setDevOtpHint(devEmailOtp || '');
      setCooldown(60);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Registration failed. Please check your details.';
      setServerError(msg);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setOtpError('');
    setVerifyingOtp(true);
    try {
      await sellerApi.verifyEmailOtp({ email: otpStepEmail, otp: otpCode.trim() });
      setOtpSuccess('Email verified! Redirecting to Seller Studio...');
      await refreshUser().catch(() => null);
      setTimeout(() => navigate('/seller', { replace: true }), 800);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Invalid OTP';
      setOtpError(msg);
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleResendOtp = async () => {
    if (cooldown > 0) return;
    setOtpError('');
    try {
      const res = await sellerApi.resendEmailOtp(otpStepEmail);
      if (res.data.data.devEmailOtp) {
        setDevOtpHint(res.data.data.devEmailOtp);
      }
      setCooldown(res.data.data.cooldownSeconds || 60);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not resend OTP yet.';
      setOtpError(msg);
    }
  };

  const handleExistingUserOnboard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setServerError('');
    if (!onboardTerms) {
      setServerError('Please accept the Seller Terms & Conditions.');
      return;
    }
    setOnboardSubmitting(true);
    try {
      const res = await sellerApi.onboardSeller({
        phone: onboardPhone.trim(),
        city: onboardCity.trim(),
        state: onboardState.trim(),
        pincode: onboardPin.trim(),
        storeName: onboardBusiness.trim(),
        businessName: onboardBusiness.trim(),
        businessType: onboardBusinessType,
        businessAddress: onboardAddress.trim()
          ? {
              line1: onboardAddress.trim(),
              city: onboardCity.trim(),
              state: onboardState.trim(),
              pincode: onboardPin.trim(),
              country: 'India',
            }
          : undefined,
        acceptTerms: true,
      });
      if (res.data.data.accessToken && res.data.data.user) {
        setSession(res.data.data.user, res.data.data.accessToken);
      } else {
        await refreshUser().catch(() => null);
      }
      if (avatarFile) {
        await sellerApi.uploadAvatar(avatarFile).catch(() => null);
        await refreshUser().catch(() => null);
      }
      if (res.data.data.emailVerificationRequired) {
        setOtpStepEmail(user.email);
        setDevOtpHint(res.data.data.devEmailOtp || '');
        setCooldown(60);
      } else {
        navigate(isApprovedSellerUser(res.data.data.user) ? '/seller' : '/become-seller', {
          replace: true,
        });
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not activate Seller Studio.';
      setServerError(msg);
    } finally {
      setOnboardSubmitting(false);
    }
  };

  return (
    <div className="seller-theme min-h-screen px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center justify-between">
          <Link to="/">
            <SwayyslLogo variant="seller" />
          </Link>
          <Link to="/" className="text-sm font-semibold text-slate-600 hover:text-orange-600">
            Back to Marketplace
          </Link>
        </div>

        <div className="seller-card p-6 sm:p-8">
          {!otpStepEmail && isAuthenticated && user ? (
            <>
              <div className="flex items-center gap-3 border-b border-slate-100 pb-5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-50 text-orange-600">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div>
                  <h1 className="text-2xl font-bold text-gray-900">Activate Seller Studio</h1>
                  <p className="text-sm text-slate-500">
                    Signed in as <strong className="text-gray-800">{user.email}</strong> — complete seller onboarding on your unified account.
                  </p>
                </div>
              </div>

              <div className="mt-4">
                <RoleSwitcher variant="card" currentPanel="public" />
              </div>

              {serverError && (
                <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {serverError}
                </div>
              )}

              <form onSubmit={handleExistingUserOnboard} className="mt-6 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-sm font-semibold text-gray-800">Mobile Number</label>
                    <input
                      type="tel"
                      required
                      value={onboardPhone}
                      onChange={(e) => setOnboardPhone(e.target.value)}
                      placeholder="9826012345"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-800">Store / Business Name</label>
                    <input
                      type="text"
                      value={onboardBusiness}
                      onChange={(e) => setOnboardBusiness(e.target.value)}
                      placeholder="e.g. Prince Fashion Store"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-800">Business Type</label>
                    <select
                      value={onboardBusinessType}
                      onChange={(e) =>
                        setOnboardBusinessType(
                          e.target.value as
                            | 'INDIVIDUAL'
                            | 'PROPRIETORSHIP'
                            | 'PARTNERSHIP'
                            | 'LLP'
                            | 'PRIVATE_LIMITED'
                        )
                      }
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    >
                      <option value="INDIVIDUAL">Individual Seller</option>
                      <option value="PROPRIETORSHIP">Sole Proprietorship</option>
                      <option value="PARTNERSHIP">Partnership</option>
                      <option value="LLP">LLP</option>
                      <option value="PRIVATE_LIMITED">Private Limited</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-800">Business Address</label>
                    <input
                      type="text"
                      value={onboardAddress}
                      onChange={(e) => setOnboardAddress(e.target.value)}
                      placeholder="Shop / Street / Landmark"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-800">Store Name</label>
                    <input
                      type="text"
                      {...register('storeName')}
                      placeholder="e.g. Prince Fashion Store"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-800">Business Type</label>
                    <select
                      {...register('businessType')}
                      defaultValue="INDIVIDUAL"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    >
                      <option value="INDIVIDUAL">Individual Seller</option>
                      <option value="PROPRIETORSHIP">Sole Proprietorship</option>
                      <option value="PARTNERSHIP">Partnership</option>
                      <option value="LLP">LLP</option>
                      <option value="PRIVATE_LIMITED">Private Limited</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-sm font-semibold text-gray-800">Business Address (Optional)</label>
                    <input
                      type="text"
                      {...register('businessAddressLine')}
                      placeholder="Street, Building or Market Area"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-800">City</label>
                    <input
                      type="text"
                      required
                      value={onboardCity}
                      onChange={(e) => setOnboardCity(e.target.value)}
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-800">State</label>
                    <input
                      type="text"
                      required
                      value={onboardState}
                      onChange={(e) => setOnboardState(e.target.value)}
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-semibold text-gray-800">PIN Code</label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={onboardPin}
                      onChange={(e) => setOnboardPin(e.target.value)}
                      placeholder="452001"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm sm:max-w-xs"
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={onboardTerms}
                    onChange={(e) => setOnboardTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-orange-600"
                  />
                  <span>
                    I accept SWAYYSL&apos;s <strong className="text-gray-900">Terms &amp; Conditions</strong>, Seller Safety Policy, and prohibited items guidelines.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={onboardSubmitting}
                  className="seller-btn-primary w-full rounded-xl py-3 text-sm font-bold disabled:opacity-60"
                >
                  {onboardSubmitting ? 'Activating Seller Studio...' : 'Activate Seller Studio'}
                </button>
              </form>
            </>
          ) : !otpStepEmail ? (
            <>
              <div className="flex items-center gap-3 border-b border-slate-100 pb-5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-50 text-orange-600">
                  <UserPlus className="h-6 w-6" />
                </div>
                <div>
                  <h1 className="text-2xl font-bold text-gray-900">Create Seller Account</h1>
                  <p className="text-sm text-slate-500">
                    Start selling on SWAYYSL across 13 categories with real-time chat &amp; analytics.
                  </p>
                </div>
              </div>

              <div className="mt-4">
                <RoleSwitcher variant="card" currentPanel="public" />
              </div>

              {serverError && (
                <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {serverError}
                </div>
              )}

              <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-5">
                {/* Optional Profile Photo */}
                <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-300 bg-white">
                    {avatarPreview ? (
                      <img src={avatarPreview} alt="Avatar preview" className="h-full w-full object-cover" />
                    ) : (
                      <Camera className="h-6 w-6 text-slate-400" />
                    )}
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-gray-900">Profile Photo (Optional)</p>
                    <p className="text-xs text-slate-500">JPG, PNG or WebP — auto-compressed before upload.</p>
                    <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:border-orange-500">
                      <span>Choose Image</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleAvatarChange}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-semibold text-gray-800">Full Name</label>
                    <input
                      type="text"
                      {...register('name')}
                      placeholder="Rohan Mehta"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                    {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name.message}</p>}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-800">Email Address</label>
                    <input
                      type="email"
                      {...register('email')}
                      placeholder="rohan@business.in"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                    {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-800">Mobile Number</label>
                    <input
                      type="tel"
                      {...register('phone')}
                      placeholder="9826012345"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                    {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone.message}</p>}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-800">Store Name</label>
                    <input
                      type="text"
                      {...register('storeName')}
                      placeholder="e.g. Prince Fashion Store"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-800">Business Type</label>
                    <select
                      {...register('businessType')}
                      defaultValue="INDIVIDUAL"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    >
                      <option value="INDIVIDUAL">Individual Seller</option>
                      <option value="PROPRIETORSHIP">Sole Proprietorship</option>
                      <option value="PARTNERSHIP">Partnership</option>
                      <option value="LLP">LLP</option>
                      <option value="PRIVATE_LIMITED">Private Limited</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-sm font-semibold text-gray-800">Business Address (Optional)</label>
                    <input
                      type="text"
                      {...register('businessAddressLine')}
                      placeholder="Street, Building or Market Area"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-800">City</label>
                    <input
                      type="text"
                      {...register('city')}
                      placeholder="Indore"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                    {errors.city && <p className="mt-1 text-xs text-red-600">{errors.city.message}</p>}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-800">State</label>
                    <input
                      type="text"
                      {...register('state')}
                      placeholder="Madhya Pradesh"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                    {errors.state && <p className="mt-1 text-xs text-red-600">{errors.state.message}</p>}
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-sm font-semibold text-gray-800">PIN Code</label>
                    <input
                      type="text"
                      maxLength={6}
                      {...register('pincode')}
                      placeholder="452001"
                      className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm sm:max-w-xs"
                    />
                    {errors.pincode && <p className="mt-1 text-xs text-red-600">{errors.pincode.message}</p>}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-800">Password</label>
                    <div className="relative mt-1">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        {...register('password')}
                        placeholder="Min 6 chars (Aa1)"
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
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex flex-1 gap-1">
                        {[1, 2, 3, 4, 5].map((lvl) => (
                          <span
                            key={lvl}
                            className={`h-1.5 flex-1 rounded-full ${
                              strength.score >= lvl ? strength.color : 'bg-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-600">{strength.label}</span>
                    </div>
                    {errors.password && <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-800">Confirm Password</label>
                    <div className="relative mt-1">
                      <input
                        type={showConfirm ? 'text' : 'password'}
                        {...register('confirmPassword')}
                        placeholder="Re-enter password"
                        className="seller-input w-full rounded-xl py-2.5 pr-10 pl-3.5 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirm((s) => !s)}
                        aria-label="Toggle confirm password visibility"
                        className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-gray-700"
                      >
                        {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {errors.confirmPassword && (
                      <p className="mt-1 text-xs text-red-600">{errors.confirmPassword.message}</p>
                    )}
                  </div>
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    {...register('acceptTerms')}
                    className="mt-0.5 h-4 w-4 accent-orange-600"
                  />
                  <span>
                    I accept SWAYYSL&apos;s <strong className="text-gray-900">Terms &amp; Conditions</strong>,{' '}
                    Seller Safety Policy, and prohibited items guidelines.
                  </span>
                </label>
                {errors.acceptTerms && (
                  <p className="text-xs text-red-600">{errors.acceptTerms.message}</p>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="seller-btn-primary w-full rounded-xl py-3 text-sm font-bold disabled:opacity-60"
                >
                  {isSubmitting ? 'Creating Seller Account...' : 'Register & Verify Email'}
                </button>
              </form>

              <p className="mt-6 text-center text-sm text-slate-500">
                Already a SWAYYSL seller?{' '}
                <Link to="/seller/login" className="font-semibold text-orange-600 hover:underline">
                  Sign in to Seller Studio
                </Link>
              </p>
            </>
          ) : (
            <div className="space-y-5 py-2">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-50 text-orange-600">
                  <MailCheck className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-gray-900">Verify Your Email with OTP</h2>
                  <p className="text-sm text-slate-500">
                    Enter the 6-digit OTP sent to <strong className="text-gray-900">{otpStepEmail}</strong>
                  </p>
                </div>
              </div>

              {devOtpHint && (
                <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-xs text-orange-800">
                  <strong>Development OTP Preview:</strong> <span className="font-mono text-sm font-bold">{devOtpHint}</span>
                </div>
              )}

              {otpError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {otpError}
                </div>
              )}

              {otpSuccess && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{otpSuccess}</span>
                </div>
              )}

              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-800">6-Digit OTP</label>
                  <input
                    type="text"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="seller-input mt-1 w-full rounded-xl px-4 py-3 text-center font-mono text-xl font-bold tracking-[0.4em]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={verifyingOtp || otpCode.length !== 6}
                  className="seller-btn-primary w-full rounded-xl py-3 text-sm font-bold disabled:opacity-60"
                >
                  {verifyingOtp ? 'Verifying...' : 'Verify & Open Seller Dashboard'}
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs">
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={cooldown > 0}
                  className="inline-flex items-center gap-1.5 font-semibold text-orange-600 disabled:text-slate-400"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {cooldown > 0 ? `Resend OTP in ${cooldown}s` : 'Resend Verification OTP'}
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/seller', { replace: true })}
                  className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-gray-800"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Verify later in Settings
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
