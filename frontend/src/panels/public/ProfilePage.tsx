import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Download, MapPin, Palette, Trash2, Upload, UserCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getUserRoles } from '../../types/auth.types';
import { authApi } from '../../api/auth.api';
import { marketplaceApi } from '../../api/marketplace.api';
import { ThemeSelector } from '../../components/common/ThemeToggle';
import { RoleSwitcher } from '../../components/common/RoleSwitcher';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { usePageMeta } from '../../utils/usePageMeta';

const profileSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  phone: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

export function ProfilePage() {
  usePageMeta({ title: 'My Profile & Account · SWAYYSL' });
  const { user, setUser, logout } = useAuth();
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Saved addresses form
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrLine, setAddrLine] = useState('');
  const [addrCity, setAddrCity] = useState(user?.location?.city || '');
  const [addrState, setAddrState] = useState(user?.location?.state || '');
  const [addrPin, setAddrPin] = useState('');
  const [addrPhone, setAddrPhone] = useState(user?.phone || '');

  // Notification & privacy prefs
  const [savedSearchAlerts, setSavedSearchAlerts] = useState(
    user?.notificationPreferences?.savedSearchAlerts !== false
  );
  const [priceDropAlerts, setPriceDropAlerts] = useState(
    user?.notificationPreferences?.priceDropAlerts !== false
  );
  const [shareActivity, setShareActivity] = useState(
    user?.privacyPreferences?.shareActivityForRecommendations !== false
  );
  const [deletePassword, setDeletePassword] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: user?.name || '',
      phone: user?.phone || '',
      city: user?.location?.city || '',
      state: user?.location?.state || '',
    },
  });

  const onSubmit = async (values: ProfileFormValues) => {
    setStatusMessage('');
    setErrorMessage('');
    try {
      const res = await authApi.updateProfile({
        name: values.name,
        phone: values.phone,
        location: {
          city: values.city || '',
          state: values.state || '',
          country: user?.location?.country || 'India',
        },
      });
      setUser(res.data.data.user);
      setStatusMessage('Profile updated successfully.');
    } catch (err: unknown) {
      setErrorMessage(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not update profile.'
      );
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await marketplaceApi.uploadCustomerAvatar(file);
      setUser(res.data.data.user);
      setStatusMessage('Profile photo updated.');
    } catch {
      setErrorMessage('Could not upload avatar image.');
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await marketplaceApi.addAddress({
        label: addrLabel,
        fullName: user?.name || 'Customer',
        line1: addrLine,
        city: addrCity,
        state: addrState,
        pincode: addrPin,
        phone: addrPhone || user?.phone || '9800000000',
      });
      if (user) setUser({ ...user, savedAddresses: res.data.data.savedAddresses || [] });
      setAddrLine('');
      setAddrPin('');
      setStatusMessage('Address added.');
    } catch {
      setErrorMessage('Could not save address.');
    }
  };

  const handleExportData = async () => {
    setErrorMessage('');
    try {
      const res = await marketplaceApi.exportAccountData();
      const blob = new Blob([JSON.stringify(res.data.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `swayysl-account-export.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setErrorMessage('Could not export account data.');
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <div className="market-card p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {user?.profileImage ? (
              <img
                src={resolveMediaUrl(user.profileImage)}
                alt={user.name}
                className="h-14 w-14 rounded-full border border-[var(--color-border)] object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
                <UserCheck className="h-6 w-6" />
              </div>
            )}
            <div>
              <h1 className="font-serif-display text-2xl font-bold text-[var(--color-text)]">
                My Profile &amp; Account Controls
              </h1>
              <p className="text-xs text-[var(--color-text-muted)]">
                {user?.email} · Roles:{' '}
                <strong className="text-[var(--color-primary)]">{getUserRoles(user).join(' · ')}</strong>
              </p>
            </div>
          </div>

          <label className="btn-soft inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold">
            <Upload className="h-3.5 w-3.5" /> Change Photo
            <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
          </label>
        </div>

        {statusMessage && (
          <div className="mt-4 rounded-xl border border-[var(--color-success-border)] bg-[var(--color-success-bg)] p-3 text-sm text-[var(--color-success-text)]">
            {statusMessage}
          </div>
        )}
        {errorMessage && (
          <div className="mt-4 rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3 text-sm text-[var(--color-danger-text)]">
            {errorMessage}
          </div>
        )}

        <div className="mt-5">
          <RoleSwitcher variant="card" currentPanel="public" />
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium">Full Name</label>
            <input type="text" {...register('name')} className="market-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm" />
            {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name.message}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium">Phone</label>
            <input type="tel" {...register('phone')} className="market-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium">City</label>
            <input type="text" {...register('city')} className="market-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium">State</label>
            <input type="text" {...register('state')} className="market-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <button type="submit" disabled={isSubmitting} className="btn-primary rounded-full px-6 py-2.5 text-sm font-semibold">
              {isSubmitting ? 'Saving...' : 'Save Personal Info'}
            </button>
          </div>
        </form>
      </div>

      {/* Saved Addresses */}
      <div className="market-card space-y-4 p-6">
        <h2 className="font-serif-display flex items-center gap-2 text-lg font-bold">
          <MapPin className="h-5 w-5 text-[var(--color-primary)]" /> Saved Delivery / Meetup Addresses
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {(user?.savedAddresses || []).map((a) => (
            <div key={a._id} className="flex items-start justify-between rounded-xl border border-[var(--color-border)] p-3 text-xs">
              <div>
                <p className="font-bold">{a.label}</p>
                <p className="text-[var(--color-text-muted)]">{a.line1}, {a.city}, {a.state} - {a.pincode}</p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (!a._id) return;
                  try {
                    const res = await marketplaceApi.deleteAddress(a._id);
                    if (user) setUser({ ...user, savedAddresses: res.data.data.savedAddresses || [] });
                  } catch {
                    setErrorMessage('Could not remove saved address.');
                  }
                }}
                className="text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddAddress} className="grid gap-2.5 text-xs sm:grid-cols-3">
          <input type="text" value={addrLabel} onChange={(e) => setAddrLabel(e.target.value)} placeholder="Label (Home/Work)" className="market-input rounded-xl px-3 py-2" />
          <input type="text" required value={addrLine} onChange={(e) => setAddrLine(e.target.value)} placeholder="Address Line" className="market-input rounded-xl px-3 py-2 sm:col-span-2" />
          <input type="text" required value={addrCity} onChange={(e) => setAddrCity(e.target.value)} placeholder="City" className="market-input rounded-xl px-3 py-2" />
          <input type="text" required value={addrState} onChange={(e) => setAddrState(e.target.value)} placeholder="State" className="market-input rounded-xl px-3 py-2" />
          <input type="text" required value={addrPin} onChange={(e) => setAddrPin(e.target.value)} placeholder="PIN Code" className="market-input rounded-xl px-3 py-2" />
          <input type="text" required value={addrPhone} onChange={(e) => setAddrPhone(e.target.value)} placeholder="Contact Phone" className="market-input rounded-xl px-3 py-2" />
          <button type="submit" className="btn-soft rounded-xl px-4 py-2 font-bold">+ Save Address</button>
        </form>
      </div>

      {/* Preferences, Privacy & Data Controls */}
      <div className="market-card space-y-4 p-6">
        <h2 className="font-serif-display text-lg font-bold">Notifications, Privacy &amp; Data Export</h2>
        <div className="space-y-2 text-xs">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={savedSearchAlerts} onChange={(e) => setSavedSearchAlerts(e.target.checked)} />
            Notify me when saved search alerts match new listings
          </label>
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={priceDropAlerts} onChange={(e) => setPriceDropAlerts(e.target.checked)} />
            Notify me when wishlisted items drop in price
          </label>
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={shareActivity} onChange={(e) => setShareActivity(e.target.checked)} />
            Use browsing &amp; search history for personalized homepage picks
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              setErrorMessage('');
              try {
                const res = await marketplaceApi.updatePreferences({
                  notificationPreferences: { savedSearchAlerts, priceDropAlerts },
                  privacyPreferences: { shareActivityForRecommendations: shareActivity },
                });
                setUser(res.data.data.user);
                setStatusMessage('Privacy & alert preferences updated.');
              } catch {
                setErrorMessage('Could not save privacy and notification preferences.');
              }
            }}
            className="btn-primary rounded-full px-5 py-2 text-xs font-bold"
          >
            Save Preferences
          </button>
          <button type="button" onClick={handleExportData} className="btn-soft inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-bold">
            <Download className="h-3.5 w-3.5" /> Export My Data (JSON)
          </button>
        </div>

        <div className="border-t border-[var(--color-border)] pt-4 text-xs">
          <p className="font-bold text-red-600">Account Deletion Request</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              type="password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="Confirm password"
              className="market-input rounded-xl px-3 py-1.5"
            />
            <button
              type="button"
              onClick={async () => {
                setErrorMessage('');
                try {
                  await marketplaceApi.requestAccountDeletion({ password: deletePassword, reason: 'User requested' });
                  await logout();
                } catch (err: unknown) {
                  setErrorMessage(
                    (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
                      'Account deletion verification failed.'
                  );
                }
              }}
              className="rounded-full bg-red-600 px-4 py-1.5 font-bold text-white"
            >
              Submit Deletion Request
            </button>
          </div>
        </div>
      </div>

      {/* Appearance */}
      <div className="market-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
            <Palette className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-serif-display text-lg font-bold">Settings &gt; Appearance</h2>
            <p className="text-xs text-[var(--color-text-muted)]">Choose Light Mode, Dark Mode, or System Default.</p>
          </div>
        </div>
        <div className="mt-5">
          <ThemeSelector />
        </div>
      </div>
    </div>
  );
}
