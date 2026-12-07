import { useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { SwayyslLogo } from '../../components/common/SwayyslLogo';

export function SellerForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [devResetToken, setDevResetToken] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setStatusMessage('');
    setSubmitting(true);
    try {
      const res = await sellerApi.forgotPassword(email.trim());
      setStatusMessage(res.data.message);
      if (res.data.data.resetToken) {
        setDevResetToken(res.data.data.resetToken);
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not process request.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="seller-theme flex min-h-screen flex-col justify-center px-4 py-12">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Link to="/">
            <SwayyslLogo variant="seller" />
          </Link>
          <Link to="/seller/login" className="text-sm font-semibold text-orange-600 hover:underline">
            Back to Sign In
          </Link>
        </div>

        <div className="seller-card p-8">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-orange-50 text-orange-600">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">Reset Seller Password</h1>
              <p className="text-xs text-slate-500">Receive a secure password reset token</p>
            </div>
          </div>

          {error && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {error}
            </div>
          )}

          {statusMessage && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
              {statusMessage}
            </div>
          )}

          {devResetToken && (
            <div className="mt-3 rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs text-orange-900">
              <p className="font-semibold">Development Reset Link:</p>
              <Link
                to={`/seller/reset-password?token=${encodeURIComponent(devResetToken)}`}
                className="mt-1 inline-block break-all font-mono font-bold text-orange-700 underline"
              >
                Click here to reset password
              </Link>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-sm font-semibold text-gray-800">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="rohan@business.in"
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="seller-btn-primary w-full rounded-xl py-3 text-sm font-bold disabled:opacity-60"
            >
              {submitting ? 'Sending...' : 'Send Reset Token'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
