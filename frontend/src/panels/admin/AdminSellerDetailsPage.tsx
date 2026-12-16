import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BadgeCheck,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiClient } from '../../api/axiosInstance';
import { sellerApi } from '../../api/seller.api';
import type { SellerApplicationItem } from '../../types/seller.types';

interface DetailedSellerRecord {
  _id: string;
  userId?: {
    _id: string;
    name?: string;
    email?: string;
    phone?: string;
    roles?: string[];
    activeRole?: string;
    sellerStatus?: string;
    isVerified?: boolean;
    isActive?: boolean;
  };
  displayName?: string;
  storeName?: string;
  businessName?: string;
  businessEmail?: string;
  businessPhone?: string;
  businessType?: string;
  businessAddress?: {
    line1?: string;
    city?: string;
    state?: string;
    pincode?: string;
    country?: string;
  };
  businessDocuments?: Array<{
    _id?: string;
    documentType: string;
    documentLast4?: string;
    mimeType?: string;
    status?: string;
    uploadedAt?: string;
  }>;
  gstNumber?: string;
  kycStatus?: string;
  verificationStatus?: string;
  approvalStatus?: string;
  isActive?: boolean;
  isVerifiedSeller?: boolean;
  businessVerified?: boolean;
  suspensionStatus?: 'ACTIVE' | 'SUSPENDED';
  suspensionReason?: string;
  rejectionReason?: string;
  resubmissionAllowed?: boolean;
  submittedAt?: string;
  approvedBy?: { name?: string; email?: string } | null;
  approvedAt?: string | null;
  rejectedBy?: { name?: string; email?: string } | null;
  rejectedAt?: string | null;
  suspendedBy?: { name?: string; email?: string } | null;
  suspendedAt?: string | null;
  createdAt?: string;
  verification?: {
    kycStatus?: string;
    kycDocumentType?: string;
    kycDocumentLast4?: string;
    kycRejectionReason?: string;
  } | null;
  metrics?: { listingsCount: number; ordersCount: number };
  application?: SellerApplicationItem | null;
}

export function AdminSellerDetailsPage() {
  const { id = '' } = useParams<{ id: string }>();
  const [seller, setSeller] = useState<DetailedSellerRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [reasonInput, setReasonInput] = useState('');
  const [allowResubmission, setAllowResubmission] = useState(true);
  const [kycPreview, setKycPreview] = useState<{ url: string; mime: string } | null>(null);

  const loadDetails = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await sellerApi.getAdminSellerById(id);
      const record = res.data.data.seller as unknown as DetailedSellerRecord;
      setSeller(record);
      setReasonInput(record.rejectionReason || record.suspensionReason || '');
    } catch {
      setErrorMsg('Failed to load seller application details.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  const handleAction = async (fn: () => Promise<unknown>, successText: string) => {
    setBusy(true);
    setErrorMsg('');
    setFeedback('');
    try {
      await fn();
      setFeedback(successText);
      await loadDetails();
    } catch (err: unknown) {
      setErrorMsg(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Action failed. Verify permissions or input.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewKyc = async () => {
    try {
      const res = await apiClient.get(`/admin/sellers/${id}/kyc-document`, {
        responseType: 'blob',
      });
      const blob = res.data as Blob;
      setKycPreview({
        url: URL.createObjectURL(blob),
        mime: blob.type || 'application/octet-stream',
      });
    } catch {
      setErrorMsg('No KYC document file uploaded yet for this seller.');
    }
  };

  if (loading) {
    return (
      <div className="market-card p-8 text-sm text-[var(--color-text-muted)]">
        Loading seller application details...
      </div>
    );
  }

  if (!seller) {
    return (
      <div className="market-card space-y-4 p-8">
        <p className="text-sm font-semibold text-red-600">{errorMsg || 'Seller not found'}</p>
        <Link to="/admin?section=sellers" className="btn-soft inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Seller Applications
        </Link>
      </div>
    );
  }

  const approval = seller.approvalStatus || 'PENDING';
  const isSuspended = approval === 'SUSPENDED' || seller.suspensionStatus === 'SUSPENDED';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/admin?section=sellers"
          className="btn-soft inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Sellers
        </Link>
        <span
          className={`rounded-full px-3.5 py-1 text-xs font-bold ${
            approval === 'APPROVED'
              ? 'bg-emerald-100 text-emerald-700'
              : approval === 'REJECTED' || isSuspended
                ? 'bg-red-100 text-red-700'
                : 'bg-amber-100 text-amber-800'
          }`}
        >
          Approval Status: {approval}
        </span>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="market-card space-y-5 p-6 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] pb-4">
            <div>
              <h1 className="font-serif-display text-2xl font-bold text-[var(--color-text)]">
                {seller.storeName || seller.businessName || seller.displayName}
              </h1>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                Applicant: <strong>{seller.userId?.name || seller.displayName}</strong> · Roles:{' '}
                {(seller.userId?.roles || []).join(', ') || 'SELLER'} · Account Status:{' '}
                <strong>{seller.userId?.sellerStatus || seller.approvalStatus || 'PENDING'}</strong>
              </p>
            </div>
            {seller.isVerifiedSeller && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700">
                <BadgeCheck className="h-3.5 w-3.5" /> Verified Seller
              </span>
            )}
          </div>

          <div className="grid gap-4 text-xs sm:grid-cols-2">
            <div className="space-y-1.5 rounded-xl bg-[var(--color-surface-soft)]/50 p-4">
              <p className="font-bold text-[var(--color-text)]">Contact &amp; Identity</p>
              <p className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
                <Mail className="h-3.5 w-3.5" /> Account: {seller.userId?.email || '—'}
              </p>
              <p className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
                <Mail className="h-3.5 w-3.5" /> Business Email: {seller.businessEmail || '—'}
              </p>
              <p className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
                <Phone className="h-3.5 w-3.5" /> Business Phone: {seller.businessPhone || '—'}
              </p>
              <p className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
                <Building2 className="h-3.5 w-3.5" /> Business Type: {seller.businessType || 'INDIVIDUAL'}
              </p>
              <p className="text-[var(--color-text-muted)]">GSTIN: {seller.gstNumber || 'Not provided'}</p>
            </div>

            <div className="space-y-1.5 rounded-xl bg-[var(--color-surface-soft)]/50 p-4">
              <p className="font-bold text-[var(--color-text)]">Business Address &amp; Metrics</p>
              <p className="flex items-start gap-1.5 text-[var(--color-text-muted)]">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {[
                    seller.businessAddress?.line1,
                    seller.businessAddress?.city,
                    seller.businessAddress?.state,
                    seller.businessAddress?.pincode,
                  ]
                    .filter(Boolean)
                    .join(', ') || 'Address pending'}
                </span>
              </p>
              <p className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
                <Clock className="h-3.5 w-3.5" /> Submitted:{' '}
                {seller.submittedAt || seller.createdAt
                  ? new Date(seller.submittedAt || seller.createdAt || '').toLocaleString('en-IN')
                  : '—'}
              </p>
              <p className="text-[var(--color-text-muted)]">
                Active State: <strong>{seller.isActive ? 'ACTIVE' : 'INACTIVE'}</strong>
              </p>
              <p className="text-[var(--color-text-muted)]">
                Listings: <strong>{seller.metrics?.listingsCount ?? 0}</strong> · Orders:{' '}
                <strong>{seller.metrics?.ordersCount ?? 0}</strong>
              </p>
            </div>
          </div>

          {/* KYC & Business Documents */}
          <div className="space-y-3 rounded-xl border border-[var(--color-border)] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-[var(--color-text)]">
                <ShieldCheck className="h-4 w-4 text-[var(--color-primary)]" />
                KYC &amp; Verification Status: {seller.verificationStatus || seller.kycStatus || 'UNVERIFIED'}
              </div>
              <button
                type="button"
                onClick={handlePreviewKyc}
                className="btn-soft inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold"
              >
                <Eye className="h-3.5 w-3.5" /> View Uploaded KYC Document
              </button>
            </div>

            {seller.businessDocuments && seller.businessDocuments.length > 0 ? (
              <div className="space-y-1.5">
                {seller.businessDocuments.map((doc, i) => (
                  <div
                    key={doc._id || i}
                    className="flex items-center justify-between rounded-lg bg-[var(--color-surface-soft)]/50 px-3 py-2"
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <FileText className="h-3.5 w-3.5" /> {doc.documentType} (•••• {doc.documentLast4 || 'XXXX'})
                    </span>
                    <span className="font-bold">{doc.status || 'PENDING'}</span>
                  </div>
                ))}
              </div>
            ) : seller.application?.documents && seller.application.documents.length > 0 ? (
              <div className="space-y-1.5">
                {seller.application.documents.map((doc, i) => (
                  <div
                    key={doc._id || i}
                    className="flex items-center justify-between rounded-lg bg-[var(--color-surface-soft)]/50 px-3 py-2"
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <FileText className="h-3.5 w-3.5" /> {doc.documentType}{' '}
                      {doc.documentLast4 ? `(•••• ${doc.documentLast4})` : ''}
                    </span>
                    <span className="font-bold">{doc.status || 'PENDING'}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[var(--color-text-muted)]">
                KYC Reference: {seller.verification?.kycDocumentType || 'None'}{' '}
                {seller.verification?.kycDocumentLast4 ? `(•••• ${seller.verification.kycDocumentLast4})` : ''}
              </p>
            )}

            {kycPreview && (
              <div className="mt-3 rounded-xl border border-[var(--color-border)] p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold">KYC Document Preview</span>
                  <button
                    type="button"
                    onClick={() => setKycPreview(null)}
                    className="text-xs font-bold text-red-600"
                  >
                    Close
                  </button>
                </div>
                {kycPreview.mime.includes('pdf') ? (
                  <iframe src={kycPreview.url} title="KYC PDF" className="h-80 w-full rounded-lg" />
                ) : (
                  <img src={kycPreview.url} alt="KYC" className="max-h-80 rounded-lg object-contain" />
                )}
              </div>
            )}
          </div>

          {/* Admin Reviewer Audit Trail */}
          <div className="grid gap-3 rounded-xl bg-[var(--color-surface-soft)]/40 p-4 text-xs sm:grid-cols-3">
            <div>
              <p className="font-bold text-[var(--color-text)]">Approval Audit</p>
              <p className="text-[var(--color-text-muted)]">
                By: {seller.approvedBy?.name || '—'}
              </p>
              <p className="text-[var(--color-text-muted)]">
                At: {seller.approvedAt ? new Date(seller.approvedAt).toLocaleString('en-IN') : '—'}
              </p>
            </div>
            <div>
              <p className="font-bold text-[var(--color-text)]">Rejection Audit</p>
              <p className="text-[var(--color-text-muted)]">
                By: {seller.rejectedBy?.name || '—'}
              </p>
              <p className="text-[var(--color-text-muted)]">
                Reason: {seller.rejectionReason || '—'}
              </p>
            </div>
            <div>
              <p className="font-bold text-[var(--color-text)]">Suspension Audit</p>
              <p className="text-[var(--color-text-muted)]">
                By: {seller.suspendedBy?.name || '—'}
              </p>
              <p className="text-[var(--color-text-muted)]">
                Reason: {seller.suspensionReason || '—'}
              </p>
            </div>
          </div>

          {seller.application?.history && seller.application.history.length > 0 && (
            <div className="space-y-2 rounded-xl border border-[var(--color-border)] p-4 text-xs">
              <p className="font-bold text-[var(--color-text)]">
                Seller Application History ({seller.application.history.length})
              </p>
              <div className="space-y-2">
                {[...seller.application.history].reverse().map((ev, idx) => {
                  const actor =
                    typeof ev.actorId === 'object' && ev.actorId !== null
                      ? ev.actorId.name || ev.actorId.email || 'Admin'
                      : 'System / User';
                  return (
                    <div
                      key={ev._id || idx}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--color-surface-soft)]/50 px-3 py-2"
                    >
                      <div>
                        <span className="font-bold text-[var(--color-primary)]">{ev.status}</span>
                        {ev.reason ? <span className="ml-2 text-[var(--color-text)]">— {ev.reason}</span> : null}
                        {ev.note && ev.note !== ev.reason ? (
                          <span className="ml-2 text-[var(--color-text-muted)]">({ev.note})</span>
                        ) : null}
                      </div>
                      <span className="text-[11px] text-[var(--color-text-muted)]">
                        {actor} · {new Date(ev.createdAt).toLocaleString('en-IN')}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Review Controls */}
        <div className="market-card h-fit space-y-4 p-6 text-xs">
          <h2 className="font-serif-display text-lg font-bold text-[var(--color-text)]">
            Admin Decision Controls
          </h2>

          <div>
            <label className="block font-semibold text-[var(--color-text)]">
              Decision Reason / Reviewer Notes
            </label>
            <textarea
              rows={3}
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              placeholder="Required when rejecting or suspending seller..."
              className="market-input mt-1 w-full rounded-xl p-3 text-xs"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--color-text-muted)]">
            <input
              type="checkbox"
              checked={allowResubmission}
              onChange={(e) => setAllowResubmission(e.target.checked)}
              className="h-4 w-4 accent-[var(--color-primary)]"
            />
            <span>Allow seller resubmission if rejected</span>
          </label>

          <div className="space-y-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                handleAction(
                  () =>
                    sellerApi.approveAdminSeller(seller._id, {
                      isVerifiedSeller: true,
                      reason: reasonInput.trim(),
                    }),
                  'Seller approved and activated!'
                )
              }
              className="flex w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-4 py-2.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" /> Approve Seller
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (reasonInput.trim().length < 3) {
                  setErrorMsg('Please specify what additional documents or details are required (min 3 characters).');
                  return;
                }
                void handleAction(
                  () =>
                    sellerApi.requestSellerInfoAdmin(seller._id, {
                      reason: reasonInput.trim(),
                    }),
                  'Additional info request sent to applicant.'
                );
              }}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-amber-600 px-4 py-2.5 font-bold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              <FileText className="h-4 w-4" /> Request Additional Info
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (reasonInput.trim().length < 3) {
                  setErrorMsg('Please enter a clear rejection reason (at least 3 characters).');
                  return;
                }
                void handleAction(
                  () =>
                    sellerApi.rejectAdminSeller(seller._id, {
                      reason: reasonInput.trim(),
                      resubmissionAllowed: allowResubmission,
                    }),
                  'Seller application rejected.'
                );
              }}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-slate-800 px-4 py-2.5 font-bold text-white hover:bg-slate-900 disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" /> Reject Application
            </button>

            {isSuspended ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleAction(
                    () => sellerApi.reactivateAdminSeller(seller._id, { reason: reasonInput.trim() }),
                    'Seller reactivated cleanly!'
                  )
                }
                className="flex w-full items-center justify-center gap-2 rounded-full bg-blue-600 px-4 py-2.5 font-bold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <RefreshCw className="h-4 w-4" /> Reactivate Seller
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    handleAction(
                      () =>
                        sellerApi.suspendAdminSeller(seller._id, {
                          suspended: true,
                          reason: reasonInput.trim() || 'Suspended by marketplace admin',
                        }),
                      'Seller suspended and selling privileges disabled.'
                    )
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-red-600 px-4 py-2.5 font-bold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  <Ban className="h-4 w-4" /> Suspend Seller Only
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    handleAction(
                      () =>
                        sellerApi.suspendAdminSeller(seller._id, {
                          suspended: true,
                          blocked: true,
                          reason: reasonInput.trim() || 'Account blocked across marketplace by Admin',
                        }),
                      'User account blocked across both Buyer and Seller panels.'
                    )
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-rose-950 px-4 py-2.5 font-bold text-white hover:bg-black disabled:opacity-50"
                >
                  <Ban className="h-4 w-4" /> Block Account (All Access)
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
