import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Camera,
  CheckCircle2,
  Clock,
  Shield,
  ShieldCheck,
  Star,
  Upload,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { useAuth } from '../../context/AuthContext';
import { compressImageFile } from '../../utils/imageCompressor';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import type { SellerProfile, SellerVerificationInfo } from '../../types/seller.types';

export function SellerProfilePage() {
  const { refreshUser } = useAuth();
  const [seller, setSeller] = useState<SellerProfile | null>(null);
  const [verification, setVerification] = useState<SellerVerificationInfo | null>(null);
  const [reviews, setReviews] = useState<
    Array<{ _id: string; rating: number; comment: string; buyerId?: { name: string }; createdAt: string }>
  >([]);

  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');
  const [about, setAbout] = useState('');

  const [kycType, setKycType] = useState<'PAN' | 'AADHAAR_MASKED' | 'GSTIN' | 'PASSPORT'>('PAN');
  const [kycNumber, setKycNumber] = useState('');
  const [kycFile, setKycFile] = useState<File | null>(null);
  const [appealMessage, setAppealMessage] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const loadProfile = async () => {
    const [profRes, secRes] = await Promise.all([
      sellerApi.getProfile(),
      sellerApi.getSecurityCenter().catch(() => null),
    ]);
    const s = profRes.data.data.seller;
    setSeller(s);
    setName(s.name || '');
    setBusinessName(s.businessName || '');
    setGstNumber(s.gstNumber || '');
    setPhone(s.phone || '');
    setAddress(s.address || '');
    setCity(s.city || '');
    setStateName(s.state || '');
    setPincode(s.pincode || '');
    setAbout(s.about || '');

    if (secRes?.data?.data?.verification) {
      setVerification(secRes.data.data.verification);
    }

    const revRes = await sellerApi.getMySellerReviews().catch(() => null);
    if (revRes) setReviews(revRes.data.data.reviews || []);
  };

  useEffect(() => {
    loadProfile();
  }, []);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const compressed = await compressImageFile(file);
      await sellerApi.uploadAvatar(compressed);
      await Promise.all([loadProfile(), refreshUser()]);
      setFeedback('Profile photo updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      await sellerApi.updateProfile({
        name,
        businessName,
        gstNumber,
        phone,
        address,
        city,
        state: stateName,
        pincode,
        about,
      });
      await Promise.all([loadProfile(), refreshUser()]);
      setFeedback('Seller profile saved successfully.');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not update profile.';
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      const formData = new FormData();
      formData.append('documentType', kycType);
      formData.append('documentNumber', kycNumber);
      if (gstNumber) formData.append('gstNumber', gstNumber);
      if (kycFile) formData.append('kycDocument', kycFile);

      await sellerApi.uploadKycDocument(formData);
      setKycNumber('');
      setKycFile(null);
      await loadProfile();
      setFeedback('Restricted KYC verification submitted securely for admin review.');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'KYC submission failed.';
      setError(msg);
    }
  };

  const handleAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    await sellerApi.submitAppeal(appealMessage);
    setAppealMessage('');
    await loadProfile();
    setFeedback('Account review appeal submitted.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Seller Profile, KYC &amp; Trust</h2>
        <p className="text-sm text-slate-500">
          Manage your business profile, GST details, encrypted KYC verification, and trust
          standing.
        </p>
      </div>

      {verification?.suspensionStatus === 'SUSPENDED' && (
        <div className="seller-card space-y-3 border-red-300 bg-red-50 p-5">
          <div className="flex items-start gap-2.5 text-sm text-red-800">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div>
              <p className="font-bold">Seller Account Suspended</p>
              <p className="text-xs">{verification.suspensionReason}</p>
              <p className="mt-1 text-xs font-semibold">
                Appeal Status: {verification.appealStatus}
              </p>
            </div>
          </div>
          {verification.appealStatus !== 'SUBMITTED' && (
            <form onSubmit={handleAppeal} className="flex flex-wrap gap-2">
              <input
                type="text"
                required
                minLength={15}
                value={appealMessage}
                onChange={(e) => setAppealMessage(e.target.value)}
                placeholder="Explain resolution / compliance steps for admin appeal..."
                className="seller-input flex-1 rounded-xl bg-white px-3.5 py-2 text-xs"
              />
              <button type="submit" className="rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white">
                Submit Appeal
              </button>
            </form>
          )}
        </div>
      )}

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

      {/* Top Identity & Trust Summary */}
      <div className="seller-card flex flex-wrap items-center justify-between gap-6 p-6">
        <div className="flex items-center gap-4">
          <div className="relative h-20 w-20 overflow-hidden rounded-2xl border border-slate-200 bg-orange-50">
            {seller?.profileImage ? (
              <img
                src={resolveMediaUrl(seller.profileImage)}
                alt={seller.name}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="flex h-full items-center justify-center text-xl font-bold text-orange-700">
                {seller?.name?.slice(0, 2).toUpperCase() || 'SW'}
              </span>
            )}
            <label className="absolute right-1 bottom-1 flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-white text-gray-800 shadow">
              <Camera className="h-3.5 w-3.5" />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAvatarUpload}
                className="hidden"
              />
            </label>
          </div>

          <div>
            <h3 className="text-xl font-bold text-gray-900">{seller?.name}</h3>
            <p className="text-xs text-slate-500">
              Member since{' '}
              {seller?.memberSince ? new Date(seller.memberSince).toLocaleDateString('en-IN') : '—'}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  seller?.emailVerified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                }`}
              >
                {seller?.emailVerified ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <Clock className="h-3 w-3" />
                )}
                Email {seller?.emailVerified ? 'Verified' : 'Unverified'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-orange-700">
                <ShieldCheck className="h-3 w-3" /> KYC: {seller?.kycStatus || 'unverified'}
              </span>
              {(seller?.isVerifiedSeller || seller?.businessVerified) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  <BadgeCheck className="h-3 w-3" />{' '}
                  {seller.businessVerified ? 'Verified Business' : 'Verified Seller'}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                Risk Score: {verification?.riskScore ?? seller?.riskScore ?? 0}/100
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-5 py-3 text-center">
          <div className="flex items-center justify-center gap-1 text-2xl font-extrabold text-gray-900">
            <Star className="h-5 w-5 fill-orange-500 text-orange-500" />
            <span>{seller?.ratingAverage ? seller.ratingAverage.toFixed(1) : 'New'}</span>
          </div>
          <p className="text-xs text-slate-500">{seller?.ratingCount ?? 0} buyer reviews</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleSaveProfile} className="seller-card space-y-4 p-6 lg:col-span-7">
          <h3 className="text-base font-bold text-gray-900">Edit Seller &amp; Business Profile</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-gray-800">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-800">Store / Business Name</label>
              <input
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-800">GSTIN (optional)</label>
              <input
                type="text"
                value={gstNumber}
                onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                placeholder="23ABCDE1234F1Z5"
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-800">Mobile Number</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-gray-800">Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-800">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-800">State</label>
              <input
                type="text"
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-800">PIN Code</label>
              <input
                type="text"
                maxLength={6}
                value={pincode}
                onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-gray-800">About Seller</label>
              <textarea
                rows={3}
                value={about}
                onChange={(e) => setAbout(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <button type="submit" disabled={saving} className="seller-btn-primary rounded-xl px-5 py-2.5 text-xs font-bold">
            {saving ? 'Saving...' : 'Save Seller Profile'}
          </button>
        </form>

        <div className="space-y-6 lg:col-span-5">
          {/* Private Restricted KYC Upload */}
          <form onSubmit={handleSubmitKyc} className="seller-card space-y-3 p-6">
            <h3 className="text-base font-bold text-gray-900">Private Identity KYC Verification</h3>
            <p className="text-xs text-slate-500">
              Status: <strong className="uppercase text-orange-600">{seller?.kycStatus}</strong>
              {seller?.kycDocumentLast4 ? ` (${seller.kycDocumentType} ••••${seller.kycDocumentLast4})` : ''}
              . Documents are stored in private restricted storage and never exposed publicly.
            </p>
            <select
              value={kycType}
              onChange={(e) => setKycType(e.target.value as 'PAN' | 'AADHAAR_MASKED' | 'GSTIN' | 'PASSPORT')}
              className="seller-input w-full rounded-xl px-3 py-2 text-sm"
            >
              <option value="PAN">PAN Card</option>
              <option value="AADHAAR_MASKED">Masked Aadhaar</option>
              <option value="GSTIN">Business GSTIN</option>
              <option value="PASSPORT">Passport</option>
            </select>
            <input
              type="text"
              required
              minLength={4}
              value={kycNumber}
              onChange={(e) => setKycNumber(e.target.value)}
              placeholder="Document ID number"
              className="seller-input w-full rounded-xl px-3 py-2 text-sm"
            />
            <label className="seller-btn-secondary flex cursor-pointer items-center justify-center gap-2 rounded-xl py-2 text-xs font-semibold">
              <Upload className="h-3.5 w-3.5" />
              <span>{kycFile ? kycFile.name : 'Upload Proof (PDF / Image, Private)'}</span>
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setKycFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
            <button type="submit" className="seller-btn-primary w-full rounded-xl py-2.5 text-xs font-bold">
              Submit Private KYC
            </button>
          </form>

          {/* Account Security Timeline */}
          <div className="seller-card space-y-2.5 p-6">
            <h3 className="inline-flex items-center gap-1.5 text-base font-bold text-gray-900">
              <Shield className="h-4 w-4 text-orange-500" /> Account Security History
            </h3>
            {!(verification?.securityEvents || []).length ? (
              <p className="text-xs text-slate-500">No recorded security events yet.</p>
            ) : (
              <div className="max-h-56 space-y-2 overflow-y-auto">
                {(verification?.securityEvents || []).slice(0, 8).map((ev, i) => (
                  <div key={i} className="rounded-xl bg-slate-50 p-2.5 text-xs">
                    <div className="flex items-center justify-between font-bold">
                      <span className={ev.severity === 'WARNING' ? 'text-amber-700' : 'text-gray-800'}>
                        {ev.event}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {new Date(ev.createdAt).toLocaleDateString('en-IN')}
                      </span>
                    </div>
                    <p className="text-slate-600">{ev.details}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Buyer Reviews */}
          <div className="seller-card p-6">
            <h3 className="text-base font-bold text-gray-900">Recent Verified Reviews</h3>
            <div className="mt-3 space-y-2.5">
              {reviews.length === 0 ? (
                <p className="text-xs text-slate-500">No buyer reviews received yet.</p>
              ) : (
                reviews.slice(0, 4).map((rev) => (
                  <div key={rev._id} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs">
                    <div className="flex items-center justify-between font-bold text-gray-900">
                      <span>{rev.buyerId?.name || 'Verified Buyer'}</span>
                      <span className="text-orange-600">★ {rev.rating}/5</span>
                    </div>
                    {rev.comment && <p className="mt-1 text-slate-600">{rev.comment}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
