import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  LayoutDashboard,
  Lock,
  ShieldAlert,
  Store,
  Upload,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { sellerApi } from '../../api/seller.api';
import { SwayyslLogo } from '../../components/common/SwayyslLogo';
import { usePageMeta } from '../../utils/usePageMeta';
import { getSellerStatusMeta } from '../../components/common/RoleSwitcher';
import { isApprovedSellerUser, type SellerAccountStatus } from '../../types/auth.types';
import type { SellerApplicationItem, SellerProfile } from '../../types/seller.types';

export function BecomeSellerPage() {
  usePageMeta({
    title: 'Become a Seller · SWAYYSL',
    description: 'Apply to sell on SWAYYSL using your unified Buyer account and track admin verification.',
  });

  const { user, refreshUser, setSession, switchRole } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const routeNotice = (location.state as { notice?: string } | null)?.notice;
  const insideCustomerShell = location.pathname.startsWith('/buyer/');

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [resubmitMode, setResubmitMode] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [serverStatus, setServerStatus] = useState<SellerAccountStatus>(
    user?.sellerStatus || 'NOT_APPLIED'
  );
  const [sellerDoc, setSellerDoc] = useState<SellerProfile | null>(null);
  const [application, setApplication] = useState<SellerApplicationItem | null>(null);

  // Application form fields
  const [fullName, setFullName] = useState(user?.name || '');
  const [mobile, setMobile] = useState(user?.phone || '');
  const [email, setEmail] = useState(user?.email || '');
  const [businessName, setBusinessName] = useState('');
  const [sellerType, setSellerType] = useState<'INDIVIDUAL' | 'BUSINESS'>('INDIVIDUAL');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState(user?.location?.city || '');
  const [stateName, setStateName] = useState(user?.location?.state || '');
  const [pincode, setPincode] = useState(user?.location?.pincode || '');
  const [documentType, setDocumentType] = useState<'PAN' | 'AADHAAR_MASKED' | 'GSTIN' | 'PASSPORT'>('PAN');
  const [documentNumber, setDocumentNumber] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [identityNotes, setIdentityNotes] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [acceptTerms, setAcceptTerms] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await sellerApi.getMySellerApplication();
      const d = res.data.data;
      setServerStatus(d.sellerStatus || 'NOT_APPLIED');
      setSellerDoc(d.seller);
      setApplication(d.application);

      if (d.application) {
        setFullName(d.application.fullName || user?.name || '');
        setMobile(d.application.mobile || user?.phone || '');
        setEmail(d.application.email || user?.email || '');
        setBusinessName(d.application.businessName || '');
        setSellerType(d.application.sellerType === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'BUSINESS');
        setAddress(d.application.address?.line1 || '');
        setCity(d.application.address?.city || user?.location?.city || '');
        setStateName(d.application.address?.state || user?.location?.state || '');
        setPincode(d.application.address?.pincode || user?.location?.pincode || '');
        if (d.application.identityVerification?.gstNumber) {
          setGstNumber(d.application.identityVerification.gstNumber);
        }
      }
    } catch {
      setErrorMsg('Unable to check your current seller application status.');
    } finally {
      setLoading(false);
    }
  }, [user?.email, user?.location?.city, user?.location?.pincode, user?.location?.state, user?.name, user?.phone]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!acceptTerms) {
      setErrorMsg('Please accept the Seller Terms & Conditions before submitting.');
      return;
    }
    if (documentNumber.trim().length < 4) {
      setErrorMsg('Please enter valid identity document details (at least 4 characters).');
      return;
    }

    const formData = new FormData();
    formData.append('fullName', fullName.trim());
    formData.append('mobile', mobile.trim());
    formData.append('email', email.trim());
    if (businessName.trim()) formData.append('businessName', businessName.trim());
    formData.append('sellerType', sellerType);
    formData.append('address', address.trim());
    formData.append('city', city.trim());
    formData.append('state', stateName.trim());
    formData.append('pincode', pincode.trim());
    formData.append('documentType', documentType);
    formData.append('documentNumber', documentNumber.trim());
    if (gstNumber.trim()) formData.append('gstNumber', gstNumber.trim().toUpperCase());
    if (identityNotes.trim()) formData.append('identityNotes', identityNotes.trim());
    formData.append('acceptTerms', 'true');
    if (docFile) {
      formData.append('document', docFile);
    }

    setSubmitting(true);
    try {
      const res = await sellerApi.applyAsSeller(formData);
      const data = res.data.data;
      setSession(data.user, data.accessToken);
      setServerStatus(data.user.sellerStatus || 'PENDING_VERIFICATION');
      setSellerDoc(data.seller);
      setApplication(data.application);
      setResubmitMode(false);
      setSuccessMsg(res.data.message || 'Seller application submitted for admin verification.');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not submit your seller application. Please check all required fields.';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnterSellerDashboard = async () => {
    setErrorMsg('');
    setSwitching(true);
    try {
      await refreshUser().catch(() => null);
      await switchRole('SELLER');
      navigate('/seller');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Seller access is not active yet.';
      setErrorMsg(msg);
    } finally {
      setSwitching(false);
    }
  };

  const statusMeta = getSellerStatusMeta(serverStatus);
  const needsMoreInfo =
    serverStatus === 'PENDING_VERIFICATION' &&
    sellerDoc?.verificationStatus === 'DOCUMENTS_REQUIRED';
  const showApplicationForm =
    serverStatus === 'NOT_APPLIED' ||
    ((serverStatus === 'REJECTED' || needsMoreInfo) && resubmitMode);
  const canOpenSellerDashboard =
    isApprovedSellerUser(user) || serverStatus === 'APPROVED';

  return (
    <div className={insideCustomerShell ? 'space-y-6' : 'seller-theme min-h-screen px-4 py-8 sm:py-10'}>
      <div className={insideCustomerShell ? 'mx-auto max-w-4xl space-y-6' : 'mx-auto max-w-4xl space-y-6'}>
        {!insideCustomerShell && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link to="/">
              <SwayyslLogo variant="seller" />
            </Link>
            <div className="flex items-center gap-2.5 text-xs font-semibold">
              <Link
                to="/buyer"
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-2 text-slate-800 hover:border-orange-500 hover:text-orange-600"
              >
                <LayoutDashboard className="h-3.5 w-3.5" /> Customer Dashboard
              </Link>
              <Link to="/" className="text-slate-600 hover:text-orange-600">
                Public Marketplace
              </Link>
            </div>
          </div>
        )}

        {routeNotice && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>{routeNotice}</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
            {successMsg}
          </div>
        )}

        {loading ? (
          <div className="seller-card p-8 text-center text-sm text-slate-500">
            Loading your unified seller verification status...
          </div>
        ) : showApplicationForm ? (
          <div className="seller-card overflow-hidden">
            {/* OLX-style Orange + Black Header */}
            <div className="bg-gradient-to-r from-[#111827] via-[#1f2937] to-[#27272a] px-6 py-6 text-white sm:px-8">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white">
                    <Store className="h-3.5 w-3.5" /> Unified Seller Application
                  </span>
                  <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
                    {resubmitMode ? 'Update & Resubmit Seller Application' : 'Become a Seller on SWAYYSL'}
                  </h1>
                  <p className="mt-1 text-xs text-slate-300 sm:text-sm">
                    Use the exact same account (<strong>{user?.email}</strong>) to buy and sell. Your Buyer features remain active while admin verifies your application.
                  </p>
                </div>
                {resubmitMode && (
                  <button
                    type="button"
                    onClick={() => setResubmitMode(false)}
                    className="rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
                  >
                    Back to Status
                  </button>
                )}
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-6 p-6 sm:p-8">
              {/* Account & Contact Info */}
              <div>
                <h2 className="text-sm font-bold text-slate-900">1. Applicant &amp; Contact Information</h2>
                <div className="mt-3 grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Full Name *</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Full Name"
                      className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Mobile Number *</label>
                    <input
                      type="tel"
                      required
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      placeholder="9826012345"
                      className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Email *</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Seller Type & Address */}
              <div className="border-t border-slate-100 pt-5">
                <h2 className="text-sm font-bold text-slate-900">2. Seller Type &amp; Pickup Address</h2>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Seller Type *</label>
                    <select
                      value={sellerType}
                      onChange={(e) => setSellerType(e.target.value as 'INDIVIDUAL' | 'BUSINESS')}
                      className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold"
                    >
                      <option value="INDIVIDUAL">Individual Seller</option>
                      <option value="BUSINESS">Business / Shop Owner</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Business / Store Name (Optional)
                    </label>
                    <input
                      type="text"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="e.g. Royal Gadgets Store"
                      className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>

                <div className="mt-4">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Street Address *</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="House / Shop No, Street, Area"
                    className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">City *</label>
                    <input
                      type="text"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Indore"
                      className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">State *</label>
                    <input
                      type="text"
                      required
                      value={stateName}
                      onChange={(e) => setStateName(e.target.value)}
                      placeholder="Madhya Pradesh"
                      className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">PIN Code *</label>
                    <input
                      type="text"
                      required
                      pattern="[0-9]{6}"
                      value={pincode}
                      onChange={(e) => setPincode(e.target.value)}
                      placeholder="452001"
                      className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Identity Verification & Documents */}
              <div className="border-t border-slate-100 pt-5">
                <h2 className="text-sm font-bold text-slate-900">3. Identity Verification &amp; Documents</h2>
                <div className="mt-3 grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Document Type *</label>
                    <select
                      value={documentType}
                      onChange={(e) =>
                        setDocumentType(e.target.value as 'PAN' | 'AADHAAR_MASKED' | 'GSTIN' | 'PASSPORT')
                      }
                      className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold"
                    >
                      <option value="PAN">PAN Card</option>
                      <option value="AADHAAR_MASKED">Masked Aadhaar</option>
                      <option value="GSTIN">GST Certificate</option>
                      <option value="PASSPORT">Passport</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      ID / Document Number *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={4}
                      value={documentNumber}
                      onChange={(e) => setDocumentNumber(e.target.value)}
                      placeholder="e.g. ABCDE1234F"
                      className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      GSTIN (Optional for Business)
                    </label>
                    <input
                      type="text"
                      value={gstNumber}
                      onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                      placeholder="23ABCDE1234F1Z5"
                      className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Upload Identity / Business Document (PDF, JPG, PNG, WebP)
                    </label>
                    <label className="flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs font-medium text-slate-700 hover:border-orange-500 hover:bg-orange-50/40">
                      <span className="flex items-center gap-2 truncate">
                        <Upload className="h-4 w-4 shrink-0 text-orange-600" />
                        <span className="truncate">
                          {docFile ? docFile.name : 'Choose document file (max 8MB)'}
                        </span>
                      </span>
                      <input
                        type="file"
                        accept=".pdf,image/jpeg,image/png,image/webp"
                        onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Verification Notes (Optional)
                    </label>
                    <input
                      type="text"
                      value={identityNotes}
                      onChange={(e) => setIdentityNotes(e.target.value)}
                      placeholder="Any extra context for reviewer"
                      className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={acceptTerms}
                  onChange={(e) => setAcceptTerms(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-orange-500"
                />
                <span>
                  I confirm all submitted identity &amp; address details are accurate and accept SWAYYSL&apos;s{' '}
                  <strong>Seller Verification &amp; Marketplace Compliance Policy</strong>.
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="seller-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-bold disabled:opacity-60"
              >
                {submitting ? 'Submitting Seller Application...' : 'Submit Seller Application'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>
        ) : (
          /* Application Status Page */
          <div className="seller-card space-y-6 p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
              <div className="space-y-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-bold ${
                    statusMeta.tone === 'approved'
                      ? 'bg-emerald-100 text-emerald-800'
                      : statusMeta.tone === 'pending'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-red-100 text-red-700'
                  }`}
                >
                  {statusMeta.tone === 'approved' ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : statusMeta.tone === 'pending' ? (
                    <Clock className="h-3.5 w-3.5" />
                  ) : statusMeta.tone === 'rejected' ? (
                    <XCircle className="h-3.5 w-3.5" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" />
                  )}
                  Seller Status: {serverStatus}
                </span>

                <h1 className="text-2xl font-extrabold text-slate-900">{statusMeta.message}</h1>
                <p className="text-xs text-slate-600 sm:text-sm">
                  Unified Account: <strong>{user?.email}</strong> · Active Dashboard:{' '}
                  <strong>{user?.activePanel || 'CUSTOMER'}</strong>
                </p>
              </div>

              <div className="flex flex-wrap gap-2.5">
                {canOpenSellerDashboard ? (
                  <button
                    type="button"
                    disabled={switching}
                    onClick={handleEnterSellerDashboard}
                    className="seller-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold disabled:opacity-60"
                  >
                    <Store className="h-4 w-4" />
                    {switching ? 'Switching...' : 'Switch to Seller Dashboard'}
                  </button>
                ) : (
                  <Link
                    to="/buyer"
                    className="seller-btn-secondary inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold"
                  >
                    <LayoutDashboard className="h-4 w-4" /> Back to Customer Dashboard
                  </Link>
                )}

                {(serverStatus === 'REJECTED' || needsMoreInfo) &&
                  sellerDoc?.resubmissionAllowed !== false && (
                    <button
                      type="button"
                      onClick={() => setResubmitMode(true)}
                      className="seller-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold"
                    >
                      {needsMoreInfo ? 'Provide Requested Info & Update' : 'Edit & Resubmit Application'}
                    </button>
                  )}
              </div>
            </div>

            {needsMoreInfo && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-bold">Additional Information Requested by Admin</p>
                  <p className="mt-0.5">
                    {application?.rejectionReason ||
                      sellerDoc?.rejectionReason ||
                      'Please provide updated identity or business verification details to continue.'}
                  </p>
                </div>
              </div>
            )}

            {(sellerDoc?.rejectionReason || application?.rejectionReason) && serverStatus === 'REJECTED' && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <div>
                  <p className="font-bold">Rejection Reason</p>
                  <p className="mt-0.5">{application?.rejectionReason || sellerDoc?.rejectionReason}</p>
                </div>
              </div>
            )}

            {sellerDoc?.suspensionReason &&
              (serverStatus === 'SUSPENDED' || serverStatus === 'BLOCKED') && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <div>
                    <p className="font-bold">Suspension / Block Notice</p>
                    <p className="mt-0.5">{sellerDoc.suspensionReason}</p>
                  </div>
                </div>
              )}

            <div className="grid gap-4 sm:grid-cols-3 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center gap-1.5 font-semibold text-slate-500">
                  <Building2 className="h-3.5 w-3.5 text-orange-600" /> Business &amp; Type
                </div>
                <p className="mt-1.5 text-sm font-bold text-slate-900">
                  {application?.businessName || sellerDoc?.storeName || fullName}
                </p>
                <p className="text-slate-600">{application?.sellerType || sellerDoc?.businessType || 'INDIVIDUAL'}</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center gap-1.5 font-semibold text-slate-500">
                  <BadgeCheck className="h-3.5 w-3.5 text-orange-600" /> Identity Verification
                </div>
                <p className="mt-1.5 text-sm font-bold text-slate-900">
                  {application?.identityVerification?.documentType || sellerDoc?.kycDocumentType || 'Submitted'}
                </p>
                <p className="text-slate-600">
                  {application?.identityVerification?.documentLast4 || sellerDoc?.kycDocumentLast4
                    ? `Ending in ••••${application?.identityVerification?.documentLast4 || sellerDoc?.kycDocumentLast4}`
                    : 'Pending check'}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center gap-1.5 font-semibold text-slate-500">
                  <CalendarClock className="h-3.5 w-3.5 text-orange-600" /> Application Timeline
                </div>
                <p className="mt-1.5 text-sm font-bold text-slate-900">
                  {(application?.createdAt || sellerDoc?.submittedAt)
                    ? new Date(application?.createdAt || sellerDoc?.submittedAt || '').toLocaleDateString('en-IN')
                    : 'Submitted'}
                </p>
                <p className="text-slate-600">
                  {application?.reviewedAt
                    ? `Reviewed ${new Date(application.reviewedAt).toLocaleDateString('en-IN')}`
                    : 'Awaiting admin decision'}
                </p>
              </div>
            </div>

            {application?.history && application.history.length > 0 && (
              <div className="space-y-2.5 border-t border-slate-100 pt-5 text-xs">
                <h2 className="flex items-center gap-1.5 font-bold text-slate-900">
                  <FileText className="h-4 w-4 text-orange-600" /> Verification History
                </h2>
                <div className="space-y-2">
                  {application.history.map((item, idx) => (
                    <div
                      key={item._id || idx}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                    >
                      <div>
                        <span className="font-bold text-slate-900">{item.status}</span>
                        {(item.note || item.reason) && (
                          <span className="ml-2 text-slate-600">— {item.reason || item.note}</span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {new Date(item.createdAt).toLocaleString('en-IN')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
