import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  MailCheck,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserX,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { useAuth } from '../../context/AuthContext';
import type { SellerProfile, SellerSession } from '../../types/seller.types';

export function SellerSettingsPage() {
  const { logout, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [seller, setSeller] = useState<SellerProfile | null>(null);
  const [sessions, setSessions] = useState<SellerSession[]>([]);
  const [providers, setProviders] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // OTP Verification
  const [emailOtp, setEmailOtp] = useState('');
  const [devOtpHint, setDevOtpHint] = useState('');
  const [phoneOtp, setPhoneOtp] = useState('');

  // 2FA Authenticator
  const [twoFaEnabled, setTwoFaEnabled] = useState(false);
  const [twoFaSecret, setTwoFaSecret] = useState('');
  const [twoFaOtpUrl, setTwoFaOtpUrl] = useState('');
  const [twoFaVerifyCode, setTwoFaVerifyCode] = useState('');
  const [twoFaDisablePassword, setTwoFaDisablePassword] = useState('');

  // Password Change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Preferences
  const [emailPrefs, setEmailPrefs] = useState({
    enquiries: true,
    orderUpdates: true,
    listingAlerts: true,
    promotions: false,
  });
  const [notifPrefs, setNotifPrefs] = useState({
    inApp: true,
    email: true,
    push: false,
    soundEnabled: true,
  });
  const [notifCategories, setNotifCategories] = useState({
    enquiries: true,
    messages: true,
    offers: true,
    listings: true,
    orders: true,
    payments: true,
    promotions: true,
    security: true,
  });
  const [privacy, setPrivacy] = useState({
    showPhoneToBuyers: false,
    showCityOnly: true,
    showOnlineStatus: true,
  });

  // Fraud Report form
  const [fraudType, setFraudType] = useState<'BUYER' | 'FAKE_LISTING'>('BUYER');
  const [fraudTargetId, setFraudTargetId] = useState('');
  const [fraudReason, setFraudReason] = useState('');

  // Delete Account
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);

  const loadSettings = async () => {
    try {
      const [profRes, secRes] = await Promise.all([
        sellerApi.getProfile(),
        sellerApi.getSecurityCenter().catch(() => null),
      ]);
      const { seller: s, providers: p } = profRes.data.data;
      setSeller(s);
      setProviders(p || {});
      setEmailPrefs(s.emailPreferences);
      setNotifPrefs(s.notificationPreferences);
      setPrivacy(s.privacySettings);

      if (secRes?.data?.data) {
        setSessions(secRes.data.data.sessions || []);
        setTwoFaEnabled(Boolean(secRes.data.data.verification?.twoFactorEnabled));
        const catPrefs = (secRes.data.data.notificationPreferences as { categories?: typeof notifCategories })?.categories;
        if (catPrefs) setNotifCategories(catPrefs);
      }
    } catch {
      setError('Could not load security and verification settings.');
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSavePreferences = async () => {
    setError('');
    setFeedback('');
    try {
      await Promise.all([
        sellerApi.updateProfile({
          emailPreferences: emailPrefs,
          notificationPreferences: notifPrefs,
          privacySettings: privacy,
        }),
        sellerApi.updateNotificationPreferences({
          ...notifPrefs,
          categories: notifCategories,
        }),
      ]);
      setFeedback('Email, category notification & privacy preferences saved.');
      await loadSettings();
    } catch {
      setError('Failed to update preferences.');
    }
  };

  const handleSetup2fa = async () => {
    setError('');
    const res = await sellerApi.setup2fa();
    setTwoFaSecret(res.data.data.secret);
    setTwoFaOtpUrl(res.data.data.otpauthUrl);
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await sellerApi.verify2fa(twoFaVerifyCode);
      setTwoFaVerifyCode('');
      setTwoFaSecret('');
      setTwoFaOtpUrl('');
      setFeedback('Two-factor authentication is now active on your Seller Studio.');
      await loadSettings();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Invalid authenticator code.'
      );
    }
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await sellerApi.disable2fa(twoFaDisablePassword);
      setTwoFaDisablePassword('');
      setFeedback('Two-factor authentication disabled.');
      await loadSettings();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Incorrect password.'
      );
    }
  };

  const handleSendEmailOtp = async () => {
    if (!seller?.email) return;
    setError('');
    try {
      const res = await sellerApi.resendEmailOtp(seller.email);
      if (res.data.data.devEmailOtp) setDevOtpHint(res.data.data.devEmailOtp);
      setFeedback('Verification OTP sent to your email.');
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Please wait before resending OTP.'
      );
    }
  };

  const handleVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seller?.email) return;
    setError('');
    try {
      await sellerApi.verifyEmailOtp({ email: seller.email, otp: emailOtp });
      setEmailOtp('');
      setDevOtpHint('');
      setFeedback('Email verified!');
      await Promise.all([loadSettings(), refreshUser()]);
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Invalid OTP'
      );
    }
  };

  const handleSendPhoneOtp = async () => {
    setError('');
    try {
      await sellerApi.sendPhoneOtp();
      setFeedback('Verification OTP sent to your registered mobile number.');
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not send SMS OTP.'
      );
    }
  };

  const handleVerifyPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seller?.phone || !phoneOtp.trim()) return;
    setError('');
    try {
      await sellerApi.verifyPhoneOtp({ phone: seller.phone, otp: phoneOtp.trim() });
      setPhoneOtp('');
      setFeedback('Mobile number verified!');
      await Promise.all([loadSettings(), refreshUser()]);
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Invalid mobile OTP.'
      );
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      await sellerApi.changePassword({ currentPassword, newPassword, confirmPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback('Password changed successfully.');
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not change password.'
      );
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setError('');
    try {
      await sellerApi.revokeSession(sessionId);
      setFeedback('Device session revoked.');
      await loadSettings();
    } catch {
      setError('Could not revoke device session.');
    }
  };

  const handleFraudSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await sellerApi.submitFraudReport({
        targetType: fraudType,
        targetId: fraudTargetId.trim() || 'UNSPECIFIED',
        reason: fraudReason,
      });
      setFraudTargetId('');
      setFraudReason('');
      setFeedback('Fraud / trust report submitted cleanly.');
    } catch {
      setError('Could not submit fraud report.');
    }
  };

  const handleUnblock = async (userId: string) => {
    setError('');
    try {
      await sellerApi.unblockUser(userId);
      setFeedback('User unblocked.');
      await loadSettings();
    } catch {
      setError('Could not unblock user.');
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await sellerApi.deleteAccount(deletePassword);
      await logout();
      navigate('/seller/login', { replace: true });
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Account deletion failed.'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Account Settings, 2FA &amp; Security</h2>
        <p className="text-sm text-slate-500">
          Configure two-factor authentication, OTP verification, device sessions, notification
          categories, and trust reports.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {feedback}
        </div>
      )}

      {/* Email, SMS & 2FA Verification */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="seller-card space-y-3 p-6">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-bold text-gray-900">
              <MailCheck className="h-5 w-5 text-orange-500" /> Email OTP
            </h3>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                seller?.emailVerified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
              }`}
            >
              {seller?.emailVerified ? 'Verified' : 'Pending'}
            </span>
          </div>

          {seller?.emailVerified ? (
            <p className="flex items-center gap-1.5 text-xs text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> Verified ({seller.email})
            </p>
          ) : (
            <form onSubmit={handleVerifyEmailOtp} className="space-y-2.5">
              {devOtpHint && (
                <p className="rounded-lg bg-orange-50 px-3 py-1.5 text-xs text-orange-800">
                  Dev OTP: <strong className="font-mono">{devOtpHint}</strong>
                </p>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={emailOtp}
                  onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder="6-digit OTP"
                  className="seller-input flex-1 rounded-xl px-3 py-2 text-xs"
                />
                <button type="submit" className="seller-btn-primary rounded-xl px-3.5 py-2 text-xs font-bold">
                  Verify
                </button>
              </div>
              <button
                type="button"
                onClick={handleSendEmailOtp}
                className="text-xs font-semibold text-orange-600 hover:underline"
              >
                Send / Resend Email OTP
              </button>
            </form>
          )}
        </div>

        <div className="seller-card space-y-3 p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-gray-900">Mobile SMS OTP</h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
              {seller?.phoneVerified ? 'Verified' : providers.smsConfigured ? 'Ready' : 'Not Configured'}
            </span>
          </div>
          {providers.smsConfigured ? (
            <form onSubmit={handleVerifyPhoneOtp} className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={phoneOtp}
                  onChange={(e) => setPhoneOtp(e.target.value)}
                  placeholder="Mobile OTP"
                  className="seller-input flex-1 rounded-xl px-3 py-2 text-xs"
                />
                <button type="submit" className="seller-btn-primary rounded-xl px-3.5 py-2 text-xs font-bold">
                  Verify
                </button>
              </div>
              <button
                type="button"
                onClick={handleSendPhoneOtp}
                className="text-xs font-semibold text-orange-600 hover:underline"
              >
                Send / Resend SMS OTP
              </button>
            </form>
          ) : (
            <p className="text-xs text-slate-500">
              Requires backend <code>SMS_PROVIDER</code> configuration.
            </p>
          )}
        </div>

        <div className="seller-card space-y-3 p-6">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-bold text-gray-900">
              <Lock className="h-4 w-4 text-orange-500" /> Two-Factor Auth (2FA)
            </h3>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                twoFaEnabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
              }`}
            >
              {twoFaEnabled ? 'Active' : 'Off'}
            </span>
          </div>
          {twoFaEnabled ? (
            <form onSubmit={handleDisable2fa} className="space-y-2">
              <input
                type="password"
                required
                value={twoFaDisablePassword}
                onChange={(e) => setTwoFaDisablePassword(e.target.value)}
                placeholder="Password to disable 2FA"
                className="seller-input w-full rounded-xl px-3 py-1.5 text-xs"
              />
              <button type="submit" className="w-full rounded-xl bg-red-50 py-1.5 text-xs font-bold text-red-700">
                Disable 2FA
              </button>
            </form>
          ) : twoFaSecret ? (
            <form onSubmit={handleVerify2fa} className="space-y-2">
              <p className="break-all rounded-lg bg-slate-50 p-2 font-mono text-[10px]">
                Secret: {twoFaSecret}
              </p>
              {twoFaOtpUrl && (
                <p className="truncate text-[10px] text-slate-400">{twoFaOtpUrl}</p>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  required
                  value={twoFaVerifyCode}
                  onChange={(e) => setTwoFaVerifyCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="6-digit app code"
                  className="seller-input flex-1 rounded-xl px-3 py-1.5 text-xs"
                />
                <button type="submit" className="seller-btn-primary rounded-xl px-3 py-1.5 text-xs font-bold">
                  Confirm
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={handleSetup2fa}
              className="seller-btn-secondary inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold"
            >
              <ShieldCheck className="h-4 w-4 text-orange-600" /> Enable TOTP 2FA
            </button>
          )}
        </div>
      </div>

      {/* Preferences & Privacy */}
      <div className="seller-card space-y-5 p-6">
        <h3 className="text-base font-bold text-gray-900">
          Notification Channels, Categories &amp; Privacy Controls
        </h3>

        <div className="grid gap-6 md:grid-cols-4 text-sm">
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Email Alerts</p>
            {(
              [
                ['enquiries', 'Buyer enquiries'],
                ['orderUpdates', 'Order updates'],
                ['listingAlerts', 'Approval & expiry'],
                ['promotions', 'Boost insights'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-xs text-gray-800">
                <input
                  type="checkbox"
                  checked={emailPrefs[k]}
                  onChange={(e) => setEmailPrefs((p) => ({ ...p, [k]: e.target.checked }))}
                  className="h-4 w-4 accent-orange-600"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Channels</p>
            {(
              [
                ['inApp', 'In-app alerts'],
                ['email', 'Email alerts'],
                ['push', 'Web Push (if configured)'],
                ['soundEnabled', 'Chat sound chime'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-xs text-gray-800">
                <input
                  type="checkbox"
                  checked={notifPrefs[k]}
                  onChange={(e) => setNotifPrefs((p) => ({ ...p, [k]: e.target.checked }))}
                  className="h-4 w-4 accent-orange-600"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Alert Categories</p>
            {(
              [
                ['offers', 'Offers & counters'],
                ['messages', 'Chat messages'],
                ['listings', 'Listing expiry & approval'],
                ['security', 'New device / security'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-xs text-gray-800">
                <input
                  type="checkbox"
                  checked={notifCategories[k]}
                  onChange={(e) =>
                    setNotifCategories((p) => ({ ...p, [k]: e.target.checked }))
                  }
                  className="h-4 w-4 accent-orange-600"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Privacy</p>
            {(
              [
                ['showPhoneToBuyers', 'Expose phone to buyers'],
                ['showCityOnly', 'Hide street address'],
                ['showOnlineStatus', 'Show online / last seen'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-xs text-gray-800">
                <input
                  type="checkbox"
                  checked={privacy[k]}
                  onChange={(e) => setPrivacy((p) => ({ ...p, [k]: e.target.checked }))}
                  className="h-4 w-4 accent-orange-600"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={handleSavePreferences}
          className="seller-btn-primary rounded-xl px-5 py-2.5 text-xs font-bold"
        >
          Save Preferences
        </button>
      </div>

      {/* Password, Fraud Report & Active Sessions */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <form onSubmit={handleChangePassword} className="seller-card space-y-3 p-6">
            <h3 className="flex items-center gap-2 text-base font-bold text-gray-900">
              <KeyRound className="h-4 w-4 text-orange-500" /> Change Password
            </h3>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="seller-input w-full rounded-xl px-3.5 py-2 text-sm"
            />
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (Aa1, min 6 chars)"
              className="seller-input w-full rounded-xl px-3.5 py-2 text-sm"
            />
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="seller-input w-full rounded-xl px-3.5 py-2 text-sm"
            />
            <button type="submit" className="seller-btn-primary rounded-xl px-5 py-2.5 text-xs font-bold">
              Update Password
            </button>
          </form>

          <form onSubmit={handleFraudSubmit} className="seller-card space-y-3 p-6">
            <h3 className="flex items-center gap-2 text-base font-bold text-gray-900">
              <AlertTriangle className="h-4 w-4 text-orange-500" /> Report Fraudulent Buyer / Fake Listing
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={fraudType}
                onChange={(e) => setFraudType(e.target.value as 'BUYER' | 'FAKE_LISTING')}
                className="seller-input rounded-xl px-3 py-2 text-xs font-semibold"
              >
                <option value="BUYER">Fraudulent Buyer</option>
                <option value="FAKE_LISTING">Fake / Scam Listing</option>
              </select>
              <input
                type="text"
                value={fraudTargetId}
                onChange={(e) => setFraudTargetId(e.target.value)}
                placeholder="Buyer / Listing ID"
                className="seller-input rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <textarea
              rows={2}
              required
              minLength={6}
              value={fraudReason}
              onChange={(e) => setFraudReason(e.target.value)}
              placeholder="Describe scam behavior or duplicate listing evidence..."
              className="seller-input w-full rounded-xl p-3 text-xs"
            />
            <button type="submit" className="seller-btn-secondary rounded-xl px-4 py-2 text-xs font-bold">
              Submit Trust Report
            </button>
          </form>
        </div>

        <div className="space-y-6">
          {/* Device Session History */}
          <div className="seller-card space-y-3 p-6">
            <h3 className="flex items-center gap-2 text-base font-bold text-gray-900">
              <Laptop className="h-4 w-4 text-orange-500" /> Login Device History &amp; Sessions
            </h3>
            {sessions.length === 0 ? (
              <p className="text-xs text-slate-500">Current browser session active.</p>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {sessions.map((sess) => (
                  <div
                    key={sess.sessionId}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                      sess.isSuspicious ? 'border-amber-200 bg-amber-50' : 'border-slate-100 bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-semibold text-gray-900">
                        {sess.isNewDevice ? '⚠️ New Device: ' : ''}
                        {sess.device}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {sess.locationHint || sess.ip || 'Web'} ·{' '}
                        {new Date(sess.lastActiveAt).toLocaleString('en-IN')} ·{' '}
                        {sess.isActive === false ? 'Revoked' : 'Active'}
                      </p>
                    </div>
                    {sess.isActive !== false && (
                      <button
                        type="button"
                        onClick={() => handleRevokeSession(sess.sessionId)}
                        className="shrink-0 font-bold text-red-600 hover:underline"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Blocked Users */}
          <div className="seller-card space-y-3 p-6">
            <h3 className="flex items-center gap-2 text-base font-bold text-gray-900">
              <UserX className="h-4 w-4 text-orange-500" /> Blocked Users
            </h3>
            {!seller?.blockedUsers?.length ? (
              <p className="text-xs text-slate-500">You haven&apos;t blocked any users.</p>
            ) : (
              <div className="space-y-2">
                {seller.blockedUsers.map((u) => (
                  <div key={u._id} className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 text-xs">
                    <span className="font-semibold text-gray-900">{u.name}</span>
                    <button
                      type="button"
                      onClick={() => handleUnblock(u._id)}
                      className="font-bold text-orange-600 hover:underline"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Danger Zone */}
      <div className="seller-card flex flex-wrap items-center justify-between gap-4 border-red-200 bg-red-50/40 p-6">
        <div className="flex items-center gap-3">
          <ShieldAlert className="h-6 w-6 text-red-600" />
          <div>
            <h3 className="text-sm font-bold text-gray-900">Account Access &amp; Deletion</h3>
            <p className="text-xs text-slate-600">
              Sign out of Seller Studio or permanently deactivate your account.
            </p>
          </div>
        </div>
        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/seller/login');
            }}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
          >
            <LogOut className="h-3.5 w-3.5" /> Logout
          </button>
          <button
            type="button"
            onClick={() => setDeleteModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete Account
          </button>
        </div>
      </div>

      {deleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleDeleteAccount} className="seller-card w-full max-w-md space-y-4 p-6">
            <h3 className="text-lg font-bold text-gray-900">Confirm Account Deletion</h3>
            <p className="text-xs text-slate-600">
              Your active ads will be deactivated. Enter your password to confirm.
            </p>
            <input
              type="password"
              required
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="Enter your password"
              className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                className="seller-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button type="submit" className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white">
                Permanently Delete
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
