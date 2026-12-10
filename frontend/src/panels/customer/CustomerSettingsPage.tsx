import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BadgeCheck,
  Bell,
  Camera,
  Download,
  Lock,
  Save,
  Shield,
  ShieldOff,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { authApi } from '../../api/auth.api';
import { marketplaceApi } from '../../api/marketplace.api';
import { useAuth } from '../../context/AuthContext';
import { usePageMeta } from '../../utils/usePageMeta';
import { compressImageFile } from '../../utils/imageCompressor';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { RoleSwitcher } from '../../components/common/RoleSwitcher';
import {
  EmptyStateCard,
  StatusBadge,
  extractApiError,
  useCustomerToast,
} from '../../components/customer/CustomerUi';

interface BlockedUserItem {
  _id: string;
  name: string;
  email?: string;
  profileImage?: string;
  location?: { city?: string };
}

export function CustomerSettingsPage() {
  usePageMeta({
    title: 'Account Settings · SWAYYSL',
    description: 'Manage profile information, notification preferences, privacy controls, blocked users, and data export.',
  });

  const { user, refreshUser } = useAuth();
  const { pushToast } = useCustomerToast();
  const navigate = useNavigate();

  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [city, setCity] = useState(user?.location?.city || '');
  const [stateVal, setStateVal] = useState(user?.location?.state || '');
  const [pincode, setPincode] = useState(user?.location?.pincode || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [notifPrefs, setNotifPrefs] = useState({
    inApp: user?.notificationPreferences?.inApp ?? true,
    email: user?.notificationPreferences?.email ?? true,
    push: user?.notificationPreferences?.push ?? false,
    savedSearchAlerts: user?.notificationPreferences?.savedSearchAlerts ?? true,
    priceDropAlerts: user?.notificationPreferences?.priceDropAlerts ?? true,
  });
  const [privacyPrefs, setPrivacyPrefs] = useState({
    showCityOnly: user?.privacyPreferences?.showCityOnly ?? true,
    shareActivityForRecommendations:
      user?.privacyPreferences?.shareActivityForRecommendations ?? true,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [blockedUsers, setBlockedUsers] = useState<BlockedUserItem[]>([]);
  const [loadingBlocked, setLoadingBlocked] = useState(true);

  const [deletePassword, setDeletePassword] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const loadBlocked = useCallback(async () => {
    try {
      const res = await marketplaceApi.getBlockedUsers();
      setBlockedUsers(res.data.data.blockedUsers || []);
    } catch {
      // Non-fatal
    } finally {
      setLoadingBlocked(false);
    }
  }, []);

  useEffect(() => {
    loadBlocked();
  }, [loadBlocked]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      pushToast('Name must be at least 2 characters.', 'error');
      return;
    }
    setSavingProfile(true);
    try {
      await authApi.updateProfile({
        name: name.trim(),
        phone: phone.trim(),
        location: {
          city: city.trim(),
          state: stateVal.trim(),
          pincode: pincode.trim(),
        },
      });
      await refreshUser();
      pushToast('Profile details updated.');
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update profile.'), 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarChange = async (file: File | undefined) => {
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const compressed = await compressImageFile(file);
      await marketplaceApi.uploadCustomerAvatar(compressed);
      await refreshUser();
      pushToast('Profile avatar updated.');
    } catch (err) {
      pushToast(extractApiError(err, 'Could not upload avatar.'), 'error');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSavePreferences = async () => {
    setSavingPrefs(true);
    try {
      await marketplaceApi.updatePreferences({
        notificationPreferences: notifPrefs,
        privacyPreferences: privacyPrefs,
      });
      await refreshUser();
      pushToast('Notification & privacy preferences saved.');
    } catch (err) {
      pushToast(extractApiError(err, 'Could not save preferences.'), 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleUnblockUser = async (targetId: string) => {
    try {
      await marketplaceApi.unblockUser(targetId);
      setBlockedUsers((prev) => prev.filter((u) => u._id !== targetId));
      pushToast('User unblocked.');
    } catch (err) {
      pushToast(extractApiError(err, 'Could not unblock user.'), 'error');
    }
  };

  const handleExportData = async () => {
    try {
      const res = await marketplaceApi.exportAccountData();
      const blob = new Blob([JSON.stringify(res.data.data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `swayysl-account-data-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast('Account data downloaded as JSON.');
    } catch (err) {
      pushToast(extractApiError(err, 'Could not export account data.'), 'error');
    }
  };

  const handleRequestDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeletingAccount(true);
    try {
      await marketplaceApi.requestAccountDeletion({
        password: deletePassword || undefined,
        reason: deleteReason.trim() || undefined,
      });
      pushToast('Account deletion request scheduled. Signing out...');
      setDeleteConfirmOpen(false);
      navigate('/login');
    } catch (err) {
      pushToast(extractApiError(err, 'Could not submit account deletion request.'), 'error');
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="customer-card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-4">
          <div className="relative h-16 w-16 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
            {user?.profileImage ? (
              <img
                src={resolveMediaUrl(user.profileImage)}
                alt={user.name}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-slate-400">
                <UserIcon className="h-7 w-7" />
              </div>
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold text-slate-900">{user?.name}</h1>
              {user?.isVerified ? (
                <StatusBadge label="Verified Account" tone="success" />
              ) : (
                <StatusBadge label="Standard Member" tone="neutral" />
              )}
            </div>
            <p className="text-xs text-slate-500">{user?.email}</p>
            <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-rose-600 hover:underline">
              <Camera className="h-3.5 w-3.5" />
              {uploadingAvatar ? 'Uploading photo...' : 'Change avatar'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={uploadingAvatar}
                className="hidden"
                onChange={(e) => handleAvatarChange(e.target.files?.[0])}
              />
            </label>
          </div>
        </div>

        <Link
          to="/forgot-password"
          className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
        >
          <Lock className="h-3.5 w-3.5 text-slate-500" /> Reset Password
        </Link>
      </div>

      <RoleSwitcher variant="card" currentPanel="buyer" />

      {/* Personal Profile */}
      <form onSubmit={handleSaveProfile} className="customer-card space-y-4 p-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <BadgeCheck className="h-4 w-4 text-rose-600" />
            <h2 className="text-sm font-bold text-slate-900">Personal Details</h2>
          </div>
          <Link to="/buyer/addresses" className="text-xs font-semibold text-rose-600 hover:underline">
            Manage Saved Addresses
          </Link>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Full Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="customer-input w-full rounded-xl px-3.5 py-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="customer-input w-full rounded-xl px-3.5 py-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">City</label>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="customer-input w-full rounded-xl px-3.5 py-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">State</label>
            <input
              value={stateVal}
              onChange={(e) => setStateVal(e.target.value)}
              className="customer-input w-full rounded-xl px-3.5 py-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Pincode</label>
            <input
              value={pincode}
              onChange={(e) => setPincode(e.target.value)}
              className="customer-input w-full rounded-xl px-3.5 py-2.5 text-xs"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="customer-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {savingProfile ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </form>

      {/* Notifications & Privacy */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="customer-card space-y-3 p-5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Bell className="h-4 w-4 text-rose-600" />
            <h2 className="text-sm font-bold text-slate-900">Notification Preferences</h2>
          </div>

          {[
            { key: 'inApp', label: 'In-App Notifications' },
            { key: 'email', label: 'Email Summaries & Order Receipts' },
            { key: 'savedSearchAlerts', label: 'Saved Search Match Alerts' },
            { key: 'priceDropAlerts', label: 'Wishlist & Price Drop Alerts' },
          ].map((item) => (
            <label key={item.key} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 px-3.5 py-2.5 text-xs font-medium text-slate-700">
              <span>{item.label}</span>
              <input
                type="checkbox"
                checked={Boolean(notifPrefs[item.key as keyof typeof notifPrefs])}
                onChange={(e) =>
                  setNotifPrefs((p) => ({ ...p, [item.key]: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-300 text-rose-600"
              />
            </label>
          ))}
        </section>

        <section className="customer-card space-y-3 p-5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Shield className="h-4 w-4 text-rose-600" />
            <h2 className="text-sm font-bold text-slate-900">Privacy & Recommendations</h2>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 px-3.5 py-2.5 text-xs font-medium text-slate-700">
            <span>Show city only on public buyer chats (hide exact street)</span>
            <input
              type="checkbox"
              checked={privacyPrefs.showCityOnly}
              onChange={(e) =>
                setPrivacyPrefs((p) => ({ ...p, showCityOnly: e.target.checked }))
              }
              className="h-4 w-4 rounded border-slate-300 text-rose-600"
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 px-3.5 py-2.5 text-xs font-medium text-slate-700">
            <span>Use browsing history for personalized recommendations</span>
            <input
              type="checkbox"
              checked={privacyPrefs.shareActivityForRecommendations}
              onChange={(e) =>
                setPrivacyPrefs((p) => ({
                  ...p,
                  shareActivityForRecommendations: e.target.checked,
                }))
              }
              className="h-4 w-4 rounded border-slate-300 text-rose-600"
            />
          </label>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={savingPrefs}
              onClick={handleSavePreferences}
              className="customer-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              {savingPrefs ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </section>
      </div>

      {/* Blocked Users */}
      <section className="customer-card space-y-3 p-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <ShieldOff className="h-4 w-4 text-slate-600" />
          <h2 className="text-sm font-bold text-slate-900">Blocked Sellers & Users</h2>
        </div>

        {loadingBlocked ? (
          <p className="text-xs text-slate-500">Loading blocked accounts...</p>
        ) : blockedUsers.length === 0 ? (
          <EmptyStateCard
            icon={ShieldOff}
            title="No blocked accounts."
            subtitle="Sellers or users you block from conversations will appear here so you can unblock them anytime."
          />
        ) : (
          <div className="space-y-2">
            {blockedUsers.map((bu) => (
              <div
                key={bu._id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 p-3"
              >
                <div>
                  <p className="text-xs font-bold text-slate-900">{bu.name}</p>
                  <p className="text-[11px] text-slate-500">{bu.location?.city || bu.email || 'Member'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleUnblockUser(bu._id)}
                  className="customer-btn-secondary rounded-xl px-3 py-1.5 text-xs font-semibold"
                >
                  Unblock
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Data Export & Account Deletion */}
      <div className="customer-card flex flex-wrap items-center justify-between gap-4 border-red-100 p-5">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Account Data & Deletion</h2>
          <p className="text-xs text-slate-500">
            Download a portable JSON copy of your SWAYYSL activity or request account deletion.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportData}
            className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5 text-rose-600" /> Export JSON Data
          </button>
          <button
            type="button"
            onClick={() => setDeleteConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-600 transition hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" /> Request Account Deletion
          </button>
        </div>
      </div>

      {deleteConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form onSubmit={handleRequestDeletion} className="customer-card w-full max-w-md space-y-4 p-6">
            <h3 className="text-base font-bold text-slate-900">Confirm Account Deletion Request</h3>
            <p className="text-xs leading-relaxed text-slate-600">
              Submitting this request schedules your customer account for deactivation and removes active sessions.
            </p>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Password Confirmation (if email login)
              </label>
              <input
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                className="customer-input w-full rounded-xl px-3.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Reason (optional)</label>
              <textarea
                rows={2}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                className="customer-input w-full rounded-xl px-3.5 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                className="customer-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deletingAccount}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deletingAccount ? 'Submitting...' : 'Confirm Deletion'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
