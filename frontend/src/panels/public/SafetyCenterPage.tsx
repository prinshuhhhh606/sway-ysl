import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Flag, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { marketplaceApi, type PlatformReportItem } from '../../api/marketplace.api';
import { usePageMeta } from '../../utils/usePageMeta';

const SAFETY_TIPS = [
  {
    title: 'Meet in Safe Public Locations',
    desc: 'Inspect items during daylight at trusted public spots. Never send booking advances to strangers without verified checkout.',
  },
  {
    title: 'Never Share OTP or Scan QR to Receive Money',
    desc: 'Legitimate buyers never ask you to enter your UPI PIN or scan a payment QR code to receive money.',
  },
  {
    title: 'Keep All Chats Inside SWAYYSL',
    desc: 'Automated scam detection warns on suspicious phishing links and preserves conversation logs if an Admin review is needed.',
  },
];

export function SafetyCenterPage() {
  usePageMeta({
    title: 'Trust & Safety Center · SWAYYSL',
    description: 'Safe trading guidelines, fraud awareness, and complaint tracking on SWAYYSL.',
  });

  const { isAuthenticated } = useAuth();
  const [reports, setReports] = useState<PlatformReportItem[]>([]);
  const [targetType, setTargetType] = useState<'LISTING' | 'SELLER' | 'USER' | 'CONVERSATION'>('LISTING');
  const [targetId, setTargetId] = useState('');
  const [reportType, setReportType] = useState('FAKE_PRODUCT');
  const [description, setDescription] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const loadReports = async () => {
    if (!isAuthenticated) return;
    const res = await marketplaceApi.getCustomerReports().catch(() => null);
    if (res?.data?.data?.reports) setReports(res.data.data.reports);
  };

  useEffect(() => {
    loadReports();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    setError('');
    try {
      await marketplaceApi.submitCustomerReport({
        targetType,
        targetId: targetId.trim(),
        reportType,
        description: description.trim(),
      });
      setTargetId('');
      setDescription('');
      setFeedback('Report submitted cleanly and escalated to SWAYYSL Moderation.');
      await loadReports();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not submit report.'
      );
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <div className="market-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-serif-display text-3xl font-bold text-[var(--color-text)]">
              SWAYYSL Trust &amp; Safety Center
            </h1>
            <p className="text-sm text-[var(--color-text-muted)]">
              Safe buying practices, fraud awareness, and real-time complaint tracking.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {SAFETY_TIPS.map((tip) => (
            <div key={tip.title} className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-input)] p-4">
              <p className="flex items-center gap-1.5 text-sm font-bold text-[var(--color-text)]">
                <Lock className="h-4 w-4 text-emerald-600" /> {tip.title}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-[var(--color-text-muted)]">{tip.desc}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="market-card space-y-4 p-6 lg:col-span-6">
          <h2 className="font-serif-display flex items-center gap-2 text-lg font-bold">
            <Flag className="h-5 w-5 text-red-500" /> Submit Safety Report
          </h2>
          {!isAuthenticated ? (
            <div className="rounded-xl border border-[var(--color-border)] p-4 text-xs">
              Please <Link to="/login" className="font-bold text-[var(--color-primary)] underline">Sign In</Link> to submit and track safety complaints.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3 text-xs">
              {feedback && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" /> {feedback}
                </div>
              )}
              {error && (
                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-red-700">
                  <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <select
                  value={targetType}
                  onChange={(e) => setTargetType(e.target.value as typeof targetType)}
                  className="market-input rounded-xl px-3 py-2"
                >
                  <option value="LISTING">Listing / Product</option>
                  <option value="SELLER">Seller Profile</option>
                  <option value="USER">Customer / User</option>
                  <option value="CONVERSATION">Suspicious Chat</option>
                </select>
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value)}
                  className="market-input rounded-xl px-3 py-2"
                >
                  <option value="FAKE_PRODUCT">Fake Product</option>
                  <option value="FRAUDULENT_SELLER">Fraudulent Seller</option>
                  <option value="SUSPICIOUS_ACTIVITY">Suspicious / Phishing Link</option>
                  <option value="MISLEADING_DESCRIPTION">Misleading Info</option>
                  <option value="SPAM">Spam</option>
                  <option value="HARASSMENT">Harassment</option>
                  <option value="OTHER">Other Policy Violation</option>
                </select>
              </div>
              <input
                type="text"
                required
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                placeholder="Listing ID, @storename, or User ID"
                className="market-input w-full rounded-xl px-3 py-2"
              />
              <textarea
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe exactly what happened so our moderation team can investigate..."
                className="market-input w-full rounded-xl px-3 py-2"
              />
              <button type="submit" className="btn-primary rounded-full px-5 py-2 font-bold">
                Submit Report
              </button>
            </form>
          )}
        </div>

        <div className="market-card space-y-4 p-6 lg:col-span-6">
          <h2 className="font-serif-display text-lg font-bold">My Complaint History</h2>
          {!isAuthenticated ? (
            <p className="text-xs text-[var(--color-text-muted)]">Sign in to view submitted reports.</p>
          ) : reports.length === 0 ? (
            <p className="text-xs text-[var(--color-text-muted)]">No complaints submitted yet.</p>
          ) : (
            <div className="space-y-3 text-xs">
              {reports.map((r) => (
                <div key={r._id} className="rounded-xl border border-[var(--color-border)] p-3">
                  <div className="flex items-center justify-between font-bold">
                    <span>{r.targetType} · {r.reportType}</span>
                    <span className="rounded-full bg-[var(--color-surface-soft)] px-2.5 py-0.5 text-[10px] text-[var(--color-primary)]">
                      {r.status}
                    </span>
                  </div>
                  <p className="mt-1 text-[var(--color-text-muted)]">{r.description}</p>
                  {r.resolutionNote && (
                    <p className="mt-1 font-semibold text-emerald-700">Resolution: {r.resolutionNote}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
