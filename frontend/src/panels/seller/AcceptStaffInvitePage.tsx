import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { setActiveSellerTenant } from '../../api/axiosInstance';
import { useAuth } from '../../context/AuthContext';
import { SwayyslLogo } from '../../components/common/SwayyslLogo';

export function AcceptStaffInvitePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isAuthenticated, refreshUser } = useAuth();
  const [token, setToken] = useState(searchParams.get('token') || '');
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await sellerApi.acceptStaffInvite(token.trim());
      const staff = res.data.data.staff as unknown as { ownerUserId?: string; role: string };
      if (staff.ownerUserId) {
        setActiveSellerTenant(staff.ownerUserId);
      }
      await refreshUser().catch(() => {});
      setStatusMsg(`Accepted team role (${staff.role})! Redirecting to Seller Studio...`);
      setTimeout(() => navigate('/buyer'), 600);
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Invitation token could not be accepted.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="seller-theme flex min-h-screen items-center justify-center px-4 py-12">
      <div className="seller-card w-full max-w-md space-y-5 p-8">
        <SwayyslLogo variant="seller" />
        <div>
          <h1 className="text-xl font-bold text-gray-900">Accept Seller Team Invitation</h1>
          <p className="mt-1 text-xs text-slate-500">
            Activate staff permissions assigned by the store owner.
          </p>
        </div>

        {!isAuthenticated ? (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
            <p>Please sign in with the email address that received this invitation first.</p>
            <Link
              to="/seller/login"
              className="seller-btn-primary inline-flex rounded-xl px-4 py-2 font-bold"
            >
              Sign in to SWAYYSL
            </Link>
          </div>
        ) : (
          <form onSubmit={handleAccept} className="space-y-4">
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}
            {statusMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                <CheckCircle2 className="h-4 w-4" /> {statusMsg}
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-gray-800">Invitation Token</label>
              <input
                type="text"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                required
                placeholder="Paste invitation token"
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="seller-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{submitting ? 'Activating...' : 'Accept & Join Store Team'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
