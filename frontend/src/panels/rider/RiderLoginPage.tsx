import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bike, Eye, EyeOff, LogIn, Truck } from 'lucide-react';
import { deliveryApi } from '../../api/delivery.api';
import { useAuth } from '../../context/AuthContext';
import { SwayyslLogo } from '../../components/common/SwayyslLogo';
import { usePageMeta } from '../../utils/usePageMeta';

const FLEET_BADGES = [
  { label: 'Two-Wheeler', sub: 'Small parcels & phones', img: '/images/vehicles/two-wheeler.svg' },
  { label: 'Three-Wheeler', sub: 'Medium appliances', img: '/images/vehicles/three-wheeler.svg' },
  { label: 'Mini Pickup', sub: 'Furniture & fridges', img: '/images/vehicles/mini-pickup.svg' },
  { label: 'Cargo Truck', sub: 'Heavy transport', img: '/images/vehicles/large-transport.svg' },
];

export function RiderLoginPage() {
  usePageMeta({
    title: 'Delivery Partner Sign In · SWAYYSL',
    description: 'Sign in to the SWAYYSL Delivery Partner Portal to go online, accept nearby pickups, and track earnings.',
  });

  const { login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const signedInUser = await login({ email: email.trim(), password });
      try {
        const res = await deliveryApi.getRiderProfile();
        const rider = res.data.data.rider;
        const isApproved =
          rider?.verificationStatus === 'APPROVED' &&
          (signedInUser.roles || []).includes('RIDER');
        if (isApproved) {
          navigate('/rider', { replace: true });
        } else {
          navigate('/rider/register', {
            replace: true,
            state: {
              notice:
                rider?.verificationStatus === 'PENDING'
                  ? 'Your delivery partner registration is still pending Admin approval. The Delivery Panel unlocks once approved.'
                  : rider?.verificationStatus === 'REJECTED'
                    ? 'Your previous rider application was rejected by Admin. Update details and resubmit.'
                    : 'Complete your Delivery Partner vehicle application and wait for Admin verification.',
            },
          });
        }
      } catch {
        navigate('/rider/register', { replace: true });
      }
    } catch (err: unknown) {
      const cleanEmail = email.trim();
      if (cleanEmail) {
        try {
          const statusRes = await deliveryApi.checkRiderApplicationStatus(cleanEmail);
          const appStatus = statusRes.data.data;
          if (appStatus?.status === 'PENDING' || appStatus?.status === 'UNDER_REVIEW') {
            setError(
              `Pending Admin Approval: Your delivery registration request (${appStatus.vehicleType?.replace(/_/g, ' ') || 'Vehicle'} · ${appStatus.registrationNumber || ''}) is awaiting Admin review. Your account will be created & login unlocked after Admin approves.`
            );
            setSubmitting(false);
            return;
          }
          if (appStatus?.status === 'REJECTED') {
            setError(
              `Application Rejected by Admin: ${appStatus.rejectionReason || 'Verification rejected.'} Please resubmit from Delivery Partner Register.`
            );
            setSubmitting(false);
            return;
          }
        } catch {
          // Ignore fallback status check errors
        }
      }
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Sign in failed. Check your email and password.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] px-4 py-10 text-slate-900">
      <div className="mx-auto max-w-5xl">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2">
            <SwayyslLogo />
          </Link>
          <div className="flex items-center gap-4 text-xs font-bold">
            <Link to="/rider/register" className="text-orange-600 hover:underline">
              Register as Delivery Partner
            </Link>
            <Link to="/" className="text-slate-600 hover:text-orange-600">
              Marketplace Home
            </Link>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Fleet Showcase */}
          <div className="flex flex-col justify-between rounded-3xl bg-zinc-950 p-7 text-white shadow-lg lg:col-span-6">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/20 px-3 py-1 text-xs font-bold text-orange-300">
                <Truck className="h-3.5 w-3.5" /> SWAYYSL Logistics Network
              </span>
              <h1 className="mt-4 text-2xl font-extrabold leading-tight sm:text-3xl">
                Delivery Partner Sign In
              </h1>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">
                Deliver local marketplace orders using your own Bike, Auto, Mini Pickup, or Heavy Cargo vehicle. Customers pick the right vehicle; nearby verified riders get instant dispatch requests.
              </p>

              <div className="mt-6 grid grid-cols-2 gap-3">
                {FLEET_BADGES.map((item) => (
                  <div
                    key={item.label}
                    className="rounded-2xl border border-white/10 bg-white/5 p-3"
                  >
                    <img
                      src={item.img}
                      alt={item.label}
                      className="h-12 w-full rounded-lg bg-white/90 object-contain p-1"
                    />
                    <p className="mt-2 text-xs font-bold text-white">{item.label}</p>
                    <p className="text-[11px] text-slate-400">{item.sub}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-6 border-t border-white/10 pt-4 text-[11px] text-slate-400">
              Uses your unified SWAYYSL account. Verified riders earn per km with Pickup &amp; Delivery OTP protection.
            </div>
          </div>

          {/* Right Login Card */}
          <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm lg:col-span-6">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-5">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-orange-50 text-orange-600">
                <Bike className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-slate-900">Sign In to Rider Portal</h2>
                <p className="text-xs text-slate-500">
                  Accept pickup requests, verify OTPs &amp; track your earnings
                </p>
              </div>
            </div>

            {error && (
              <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Registered Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="rider@swayysl.in"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 focus:bg-white"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700">Password</label>
                  <Link to="/forgot-password" className="text-xs font-semibold text-orange-600 hover:underline">
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 pr-10 text-sm outline-none focus:border-orange-500 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-orange-600 px-5 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-orange-700 disabled:opacity-60"
              >
                <LogIn className="h-4 w-4" />
                {submitting ? 'Signing in...' : 'Sign In as Delivery Partner'}
              </button>
            </form>

            <div className="mt-6 space-y-2 border-t border-slate-100 pt-5 text-center text-xs text-slate-500">
              <p>
                New delivery partner with a bike, auto, or pickup?{' '}
                <Link to="/rider/register" className="font-bold text-orange-600 hover:underline">
                  Register Vehicle &amp; Start
                </Link>
              </p>
              <p>
                Looking to buy or sell instead?{' '}
                <Link to="/login" className="font-semibold text-slate-700 hover:underline">
                  Customer Login
                </Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
