import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  LayoutDashboard,
  ShieldAlert,
  Sparkles,
  Store,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { isApprovedRiderUser, isApprovedSellerUser, type SellerAccountStatus } from '../../types/auth.types';

export function getSellerStatusMeta(status?: SellerAccountStatus): {
  status: SellerAccountStatus;
  label: string;
  message: string;
  tone: 'neutral' | 'pending' | 'approved' | 'rejected' | 'suspended';
} {
  switch (status) {
    case 'PENDING_VERIFICATION':
      return {
        status: 'PENDING_VERIFICATION',
        label: 'Pending Verification',
        message: 'Your seller application is under review.',
        tone: 'pending',
      };
    case 'APPROVED':
      return {
        status: 'APPROVED',
        label: 'Approved Seller',
        message: 'Your seller account is approved. Start selling!',
        tone: 'approved',
      };
    case 'REJECTED':
      return {
        status: 'REJECTED',
        label: 'Application Rejected',
        message: 'Your seller application was rejected. Check the reason.',
        tone: 'rejected',
      };
    case 'SUSPENDED':
    case 'BLOCKED':
      return {
        status,
        label: status === 'BLOCKED' ? 'Account Blocked' : 'Account Suspended',
        message: 'Your seller account is temporarily suspended.',
        tone: 'suspended',
      };
    default:
      return {
        status: 'NOT_APPLIED',
        label: 'Not Applied',
        message: 'Apply to unlock product listings, buyer leads, orders & seller analytics.',
        tone: 'neutral',
      };
  }
}

interface RoleSwitcherProps {
  currentPanel?: 'buyer' | 'seller' | 'public';
  variant?: 'header' | 'dropdown' | 'card';
  onAfterNavigate?: () => void;
}

export function RoleSwitcher({
  currentPanel = 'public',
  variant = 'card',
  onAfterNavigate,
}: RoleSwitcherProps) {
  const { user, switchRole, activePanel } = useAuth();
  const navigate = useNavigate();
  const [switchingTo, setSwitchingTo] = useState<'BUYER' | 'SELLER' | null>(null);
  const [switchError, setSwitchError] = useState('');

  if (!user) return null;

  const approvedSeller = isApprovedSellerUser(user);
  const statusMeta = getSellerStatusMeta(user.sellerStatus);

  const handleSwitch = async (targetRole: 'BUYER' | 'SELLER') => {
    setSwitchError('');
    setSwitchingTo(targetRole);
    try {
      await switchRole(targetRole);
      onAfterNavigate?.();
      navigate(targetRole === 'SELLER' ? '/seller' : '/buyer');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not switch dashboard right now.';
      setSwitchError(msg);
    } finally {
      setSwitchingTo(null);
    }
  };

  if (variant === 'header') {
    if (approvedSeller) {
      const targetRole = currentPanel === 'seller' ? 'BUYER' : 'SELLER';
      return (
        <button
          type="button"
          disabled={switchingTo !== null}
          onClick={() => handleSwitch(targetRole)}
          title={
            targetRole === 'SELLER'
              ? 'Switch to Seller Dashboard'
              : 'Switch to Customer Dashboard'
          }
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${
            currentPanel === 'seller'
              ? 'border border-slate-200 bg-white text-slate-800 hover:border-orange-400 hover:text-orange-600'
              : 'border border-[var(--color-border)] bg-[var(--color-surface-soft)] text-[var(--color-primary)] hover:border-[var(--color-primary)]'
          }`}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {switchingTo
              ? 'Switching...'
              : targetRole === 'SELLER'
                ? 'Switch to Seller Dashboard'
                : 'Switch to Customer Dashboard'}
          </span>
        </button>
      );
    }

    return (
      <Link
        to="/become-seller"
        onClick={onAfterNavigate}
        className="inline-flex items-center gap-1.5 rounded-full bg-orange-500 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-orange-600"
      >
        <Store className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">
          {user.sellerStatus && user.sellerStatus !== 'NOT_APPLIED'
            ? statusMeta.label
            : 'Become a Seller'}
        </span>
      </Link>
    );
  }

  if (variant === 'dropdown') {
    if (approvedSeller) {
      return (
        <div className="space-y-1">
          <button
            type="button"
            disabled={switchingTo !== null}
            onClick={() => handleSwitch('BUYER')}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[var(--color-text)] transition hover:bg-[var(--color-surface-soft)] disabled:opacity-60"
          >
            <LayoutDashboard className="h-3.5 w-3.5 text-[var(--color-primary)]" />
            <span>{switchingTo === 'BUYER' ? 'Switching...' : 'Switch to Customer Dashboard'}</span>
          </button>
          <button
            type="button"
            disabled={switchingTo !== null}
            onClick={() => handleSwitch('SELLER')}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-orange-600 transition hover:bg-orange-50 dark:text-orange-400 dark:hover:bg-white/10 disabled:opacity-60"
          >
            <Store className="h-3.5 w-3.5" />
            <span>{switchingTo === 'SELLER' ? 'Switching...' : 'Switch to Seller Dashboard'}</span>
          </button>
          {switchError && <p className="px-3 text-[11px] text-red-600">{switchError}</p>}
        </div>
      );
    }

    return (
      <div className="space-y-1">
        <Link
          to="/buyer"
          onClick={onAfterNavigate}
          className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]"
        >
          <LayoutDashboard className="h-3.5 w-3.5 text-[var(--color-primary)]" />
          <span>Customer Dashboard</span>
        </Link>
        <Link
          to="/become-seller"
          onClick={onAfterNavigate}
          className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-orange-600 hover:bg-orange-50 dark:text-orange-400 dark:hover:bg-white/10"
        >
          <span className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5" /> Become a Seller
          </span>
          {user.sellerStatus && user.sellerStatus !== 'NOT_APPLIED' && (
            <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-700">
              {statusMeta.label}
            </span>
          )}
        </Link>
      </div>
    );
  }

  // Full card mode for Profile / Dashboards
  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-text-subtle)]">
            Unified Account &amp; Role Switcher
          </p>
          <h3 className="font-serif-display mt-0.5 text-lg font-bold text-[var(--color-text)]">
            {approvedSeller ? 'Buyer + Seller Unified Access Active' : 'Buyer Account · Seller Upgrade'}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{statusMeta.message}</p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
            statusMeta.tone === 'approved'
              ? 'border-emerald-300/70 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : statusMeta.tone === 'pending'
                ? 'border-amber-300/70 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : statusMeta.tone === 'rejected' || statusMeta.tone === 'suspended'
                  ? 'border-red-300/70 bg-red-500/10 text-red-700 dark:text-red-300'
                  : 'border-[var(--color-border)] bg-[var(--color-surface-soft)] text-[var(--color-text-muted)]'
          }`}
        >
          {statusMeta.tone === 'approved' ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : statusMeta.tone === 'pending' ? (
            <Clock className="h-3.5 w-3.5" />
          ) : statusMeta.tone === 'rejected' ? (
            <XCircle className="h-3.5 w-3.5" />
          ) : statusMeta.tone === 'suspended' ? (
            <ShieldAlert className="h-3.5 w-3.5" />
          ) : (
            <Store className="h-3.5 w-3.5" />
          )}
          <span>{statusMeta.label}</span>
        </span>
      </div>

      {switchError && (
        <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {switchError}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2.5">
        {approvedSeller ? (
          <>
            <button
              type="button"
              disabled={switchingTo !== null}
              onClick={() => handleSwitch('BUYER')}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition disabled:opacity-60 ${
                activePanel === 'CUSTOMER'
                  ? 'btn-primary'
                  : 'btn-soft'
              }`}
            >
              <LayoutDashboard className="h-3.5 w-3.5" />
              {switchingTo === 'BUYER' ? 'Switching...' : 'Switch to Customer Dashboard'}
            </button>
            <button
              type="button"
              disabled={switchingTo !== null}
              onClick={() => handleSwitch('SELLER')}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition disabled:opacity-60 ${
                activePanel === 'SELLER'
                  ? 'bg-orange-500 text-white shadow-sm hover:bg-orange-600'
                  : 'border border-orange-300 bg-orange-50 text-orange-700 hover:bg-orange-100 dark:border-orange-500/40 dark:bg-orange-950/30 dark:text-orange-300'
              }`}
            >
              <Store className="h-3.5 w-3.5" />
              {switchingTo === 'SELLER' ? 'Switching...' : 'Switch to Seller Dashboard'}
            </button>
          </>
        ) : (
          <>
            <Link to="/buyer" className="btn-soft inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold">
              <LayoutDashboard className="h-3.5 w-3.5 text-[var(--color-primary)]" />
              Customer Dashboard
            </Link>
            <Link
              to="/become-seller"
              className="inline-flex items-center gap-2 rounded-full bg-orange-500 px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-orange-600"
            >
              <Store className="h-3.5 w-3.5" />
              {user.sellerStatus && user.sellerStatus !== 'NOT_APPLIED'
                ? 'View Seller Application'
                : 'Become a Seller'}
            </Link>
            <Link
              to={isApprovedRiderUser(user) ? '/rider' : '/rider/register'}
              className="btn-soft inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold"
            >
              {isApprovedRiderUser(user)
                ? 'Delivery Partner Portal'
                : user.riderStatus === 'PENDING'
                  ? 'Rider Approval Pending'
                  : 'Become Delivery Partner'}
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
