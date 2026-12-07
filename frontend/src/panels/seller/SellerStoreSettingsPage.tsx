import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ExternalLink,
  Plus,
  Save,
  Store,
  Trash2,
  Upload,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { WizardSkeleton } from '../../components/common/SkeletonLoader';
import type { ListingItem, SellerStoreItem, StoreBranch } from '../../types/seller.types';

export function SellerStoreSettingsPage() {
  const [store, setStore] = useState<SellerStoreItem | null>(null);
  const [myListings, setMyListings] = useState<ListingItem[]>([]);
  const [storeStats, setStoreStats] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Editable form state
  const [storeName, setStoreName] = useState('');
  const [username, setUsername] = useState('');
  const [description, setDescription] = useState('');
  const [legalName, setLegalName] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [supportHours, setSupportHours] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [instagram, setInstagram] = useState('');
  const [facebook, setFacebook] = useState('');
  const [website, setWebsite] = useState('');
  const [showPhone, setShowPhone] = useState(false);
  const [showEmail, setShowEmail] = useState(false);
  const [showAddress, setShowAddress] = useState(false);
  const [showSoldListings, setShowSoldListings] = useState(false);
  const [allowOffers, setAllowOffers] = useState(true);
  const [featuredIds, setFeaturedIds] = useState<string[]>([]);
  const [branches, setBranches] = useState<StoreBranch[]>([]);

  useEffect(() => {
    Promise.all([
      sellerApi.getMyStoreSettings(),
      sellerApi.getMyListings({ status: 'ACTIVE', limit: 40 }),
      sellerApi.getMyStoreAnalytics(),
    ])
      .then(([sRes, lRes, aRes]) => {
        const s = sRes.data.data.store;
        setStore(s);
        setStoreName(s.storeName || '');
        setUsername(s.username || '');
        setDescription(s.description || '');
        setLegalName(s.businessInfo?.legalName || '');
        setGstNumber(s.businessInfo?.gstNumber || '');
        setSupportHours(s.businessInfo?.supportHours || '10:00 AM - 7:00 PM');
        setSupportEmail(s.businessInfo?.supportEmail || '');
        setWhatsapp(s.socialLinks?.whatsapp || '');
        setInstagram(s.socialLinks?.instagram || '');
        setFacebook(s.socialLinks?.facebook || '');
        setWebsite(s.socialLinks?.website || '');
        setShowPhone(Boolean(s.publicContactPreferences?.showPhone));
        setShowEmail(Boolean(s.publicContactPreferences?.showEmail));
        setShowAddress(Boolean(s.publicContactPreferences?.showAddress));
        setShowSoldListings(Boolean(s.publicContactPreferences?.showSoldListings));
        setAllowOffers(s.publicContactPreferences?.allowOffers !== false);
        setFeaturedIds(s.featuredListingIds || []);
        setBranches(s.branches || []);
        setMyListings(lRes.data.data.items || []);
        setStoreStats(aRes.data.data.analytics || {});
      })
      .finally(() => setLoading(false));
  }, []);

  const handleUploadAsset = async (e: React.ChangeEvent<HTMLInputElement>, kind: 'logo' | 'banner') => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await sellerApi.uploadStoreAsset(file, kind);
    setStore(res.data.data.store);
    setFeedback(`Store ${kind} updated!`);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const res = await sellerApi.updateMyStoreSettings({
        storeName,
        username,
        description,
        businessInfo: {
          legalName,
          gstNumber,
          supportHours,
          supportEmail,
        },
        socialLinks: { whatsapp, instagram, facebook, website },
        publicContactPreferences: {
          showPhone,
          showEmail,
          showAddress,
          showSoldListings,
          allowOffers,
        },
        featuredListingIds: featuredIds,
        branches,
      });
      setStore(res.data.data.store);
      setFeedback('Storefront customization saved!');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not update storefront.';
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const toggleFeatured = (id: string) => {
    setFeaturedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const addBranch = () => {
    setBranches((prev) => [
      ...prev,
      { branchName: `Branch ${prev.length + 1}`, city: '', state: '', pincode: '', address: '' },
    ]);
  };

  if (loading) {
    return <WizardSkeleton theme="seller" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Public Seller Storefront</h2>
          <p className="text-sm text-slate-500">
            Customize your dedicated storefront URL <code>/seller/{username || store?.username}</code>.
          </p>
        </div>

        {store?.username && (
          <Link
            to={`/seller/${store.username}`}
            target="_blank"
            className="seller-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold"
          >
            <ExternalLink className="h-4 w-4" /> View Live Store
          </Link>
        )}
      </div>

      {/* Store Analytics Strip */}
      <div className="grid gap-4 sm:grid-cols-4">
        {[
          { label: 'Store Views', value: Number(storeStats.viewCount || 0) },
          { label: 'Followers', value: Number(storeStats.followersCount || 0) },
          { label: 'Contact Clicks', value: Number(storeStats.contactClicks || 0) },
          { label: 'Active Products', value: Number(storeStats.activeListings || 0) },
        ].map((st) => (
          <div key={st.label} className="seller-card p-4">
            <p className="text-xs font-medium text-slate-500">{st.label}</p>
            <p className="mt-1 text-2xl font-extrabold text-gray-900">{st.value}</p>
          </div>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}
      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          <CheckCircle2 className="h-4 w-4" /> {feedback}
        </div>
      )}

      {/* Banner & Logo Upload */}
      <div className="seller-card grid gap-6 p-6 md:grid-cols-2">
        <div>
          <p className="text-sm font-bold text-gray-900">Store Logo</p>
          <div className="mt-3 flex items-center gap-4">
            <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl bg-slate-100">
              {store?.logoUrl ? (
                <img src={resolveMediaUrl(store.logoUrl)} alt="Logo" className="h-full w-full object-cover" />
              ) : (
                <Store className="h-8 w-8 text-orange-500" />
              )}
            </div>
            <label className="seller-btn-secondary inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold">
              <Upload className="h-3.5 w-3.5" /> Upload Logo
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleUploadAsset(e, 'logo')}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div>
          <p className="text-sm font-bold text-gray-900">Store Banner</p>
          <div className="mt-3 flex items-center gap-4">
            <div className="h-20 w-40 overflow-hidden rounded-2xl bg-slate-100">
              {store?.bannerUrl && (
                <img src={resolveMediaUrl(store.bannerUrl)} alt="Banner" className="h-full w-full object-cover" />
              )}
            </div>
            <label className="seller-btn-secondary inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold">
              <Upload className="h-3.5 w-3.5" /> Upload Banner
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleUploadAsset(e, 'banner')}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        <div className="seller-card grid gap-4 p-6 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-bold text-gray-800">Store Name *</label>
            <input
              type="text"
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              required
              className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-800">Unique Username Slug *</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
              required
              className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-bold text-gray-800">Store Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-800">Legal Business Name</label>
            <input
              type="text"
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-800">GSTIN (optional)</label>
            <input
              type="text"
              value={gstNumber}
              onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
              className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-800">Support Email</label>
            <input
              type="email"
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-800">Support Hours</label>
            <input
              type="text"
              value={supportHours}
              onChange={(e) => setSupportHours(e.target.value)}
              className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
            />
          </div>
        </div>

        {/* Social Links & Public Preferences */}
        <div className="seller-card grid gap-6 p-6 md:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-gray-900">Social Links</h3>
            <input
              type="text"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="WhatsApp link or business handle"
              className="seller-input w-full rounded-xl px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={instagram}
              onChange={(e) => setInstagram(e.target.value)}
              placeholder="Instagram URL"
              className="seller-input w-full rounded-xl px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={facebook}
              onChange={(e) => setFacebook(e.target.value)}
              placeholder="Facebook Page URL"
              className="seller-input w-full rounded-xl px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="Official Website URL"
              className="seller-input w-full rounded-xl px-3 py-2 text-xs"
            />
          </div>

          <div className="space-y-2.5 text-xs font-medium text-gray-800">
            <h3 className="text-sm font-bold text-gray-900">Privacy &amp; Showcase Preferences</h3>
            {[
              ['Display Phone publicly on storefront (opt-in)', showPhone, setShowPhone],
              ['Display Support Email on storefront', showEmail, setShowEmail],
              ['Show full street address on storefront', showAddress, setShowAddress],
              ['Showcase Sold Listings on storefront', showSoldListings, setShowSoldListings],
              ['Allow buyer price offers on negotiable items', allowOffers, setAllowOffers],
            ].map(([label, checked, setter]) => (
              <label key={String(label)} className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 p-2.5">
                <input
                  type="checkbox"
                  checked={Boolean(checked)}
                  onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                  className="h-4 w-4 accent-orange-600"
                />
                <span>{String(label)}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Store Branches */}
        <div className="seller-card space-y-4 p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-gray-900">Multi-Store Branches</h3>
            <button
              type="button"
              onClick={addBranch}
              className="seller-btn-secondary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" /> Add Branch
            </button>
          </div>
          {branches.map((b, idx) => (
            <div key={idx} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-5">
              <input
                type="text"
                value={b.branchName}
                onChange={(e) =>
                  setBranches((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, branchName: e.target.value } : row))
                  )
                }
                placeholder="Branch Name"
                className="seller-input rounded-lg px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={b.city}
                onChange={(e) =>
                  setBranches((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, city: e.target.value } : row))
                  )
                }
                placeholder="City"
                className="seller-input rounded-lg px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={b.state}
                onChange={(e) =>
                  setBranches((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, state: e.target.value } : row))
                  )
                }
                placeholder="State"
                className="seller-input rounded-lg px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={b.pincode}
                onChange={(e) =>
                  setBranches((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, pincode: e.target.value } : row))
                  )
                }
                placeholder="PIN"
                className="seller-input rounded-lg px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => setBranches((prev) => prev.filter((_, i) => i !== idx))}
                className="inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-50 px-2 text-xs font-semibold text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        {/* Featured Products Selector */}
        {myListings.length > 0 && (
          <div className="seller-card space-y-3 p-6">
            <h3 className="text-sm font-bold text-gray-900">Featured Products on Storefront</h3>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {myListings.slice(0, 12).map((l) => (
                <label
                  key={l._id}
                  className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 p-2.5 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={featuredIds.includes(l._id)}
                    onChange={() => toggleFeatured(l._id)}
                    className="h-4 w-4 accent-orange-600"
                  />
                  <span className="truncate font-semibold text-gray-900">{l.title}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="seller-btn-primary inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'Saving Storefront...' : 'Save Storefront Settings'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
