import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileUp, Paperclip, Plus, Send, ShieldAlert } from 'lucide-react';
import { marketplaceApi } from '../../api/marketplace.api';
import { sellerApi } from '../../api/seller.api';
import { usePageMeta } from '../../utils/usePageMeta';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import {
  EmptyStateCard,
  ErrorRetryBanner,
  StatusBadge,
  extractApiError,
  useCustomerToast,
} from '../../components/customer/CustomerUi';
import type { OrderItem, SupportMessageItem, SupportTicketItem } from '../../types/seller.types';

const DISPUTE_TYPES = [
  { value: 'ORDER_ISSUE', label: 'Order / Delivery Issue' },
  { value: 'PRODUCT_MISMATCH', label: 'Product Not as Described' },
  { value: 'PAYMENT_ISSUE', label: 'Payment or Refund Query' },
  { value: 'NO_RESPONSE', label: 'Seller Unresponsive' },
  { value: 'FRAUD', label: 'Suspicious / Fraud Concern' },
  { value: 'OTHER', label: 'General Support' },
];

function ticketTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'rose' {
  if (status === 'RESOLVED' || status === 'CLOSED') return 'success';
  if (status === 'IN_PROGRESS' || status === 'WAITING_FOR_SELLER') return 'rose';
  return 'warning';
}

export function CustomerDisputesPage() {
  usePageMeta({
    title: 'Disputes & Support Tickets · SWAYYSL',
    description: 'Open purchase disputes, submit evidence, and follow support team resolution threads.',
  });

  const { pushToast } = useCustomerToast();
  const [searchParams] = useSearchParams();

  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // New Dispute Form
  const [type, setType] = useState<'DISPUTE' | 'SUPPORT' | 'BUG_REPORT'>('DISPUTE');
  const [disputeType, setDisputeType] = useState('ORDER_ISSUE');
  const [orderId, setOrderId] = useState(searchParams.get('orderId') || '');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('MEDIUM');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [attachments, setAttachments] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Selected Ticket Thread
  const [activeTicket, setActiveTicket] = useState<SupportTicketItem | null>(null);
  const [threadMessages, setThreadMessages] = useState<SupportMessageItem[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);

  const loadDisputes = useCallback(async () => {
    setError('');
    try {
      const [disputesRes, ordersRes] = await Promise.all([
        marketplaceApi.getCustomerDisputes(),
        sellerApi.getBuyerOrders(),
      ]);
      const list = disputesRes.data.data.tickets || [];
      setTickets(list);
      setOrders(ordersRes.data.data.orders || []);
      if (!activeTicket && list.length > 0) {
        setActiveTicket(list[0]);
      }
    } catch (err) {
      setError(extractApiError(err, 'Unable to load support tickets.'));
    } finally {
      setLoading(false);
    }
  }, [activeTicket]);

  const loadThread = useCallback(
    async (ticketId: string) => {
      setLoadingThread(true);
      try {
        const res = await marketplaceApi.getCustomerDisputeThread(ticketId);
        setActiveTicket(res.data.data.ticket);
        setThreadMessages(res.data.data.messages || []);
      } catch (err) {
        pushToast(extractApiError(err, 'Could not load ticket conversation.'), 'error');
      } finally {
        setLoadingThread(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    loadDisputes();
  }, [loadDisputes]);

  useEffect(() => {
    if (activeTicket?._id) {
      loadThread(activeTicket._id);
    }
  }, [activeTicket?._id, loadThread]);

  const handleUploadEvidence = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const res = await sellerApi.uploadSupportAttachment(file);
      setAttachments((prev) => [...prev, res.data.data.url]);
      pushToast('Evidence file attached.');
    } catch (err) {
      pushToast(extractApiError(err, 'Could not upload evidence attachment.'), 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subject.trim().length < 4 || description.trim().length < 10) {
      pushToast('Subject (4+ chars) and detailed description (10+ chars) are required.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await marketplaceApi.createCustomerDispute({
        type,
        disputeType: type === 'DISPUTE' ? disputeType : '',
        category: type === 'DISPUTE' ? disputeType : 'Support',
        subject: subject.trim(),
        description: description.trim(),
        priority,
        orderId: orderId || undefined,
        attachments,
      });
      pushToast(`Ticket ${res.data.data.ticket.ticketNumber} created.`);
      setSubject('');
      setDescription('');
      setAttachments([]);
      setActiveTicket(res.data.data.ticket);
      await loadDisputes();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not create support ticket.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    setReplying(true);
    try {
      const res = await marketplaceApi.replyCustomerDispute(activeTicket._id, replyText.trim());
      setThreadMessages((prev) => [...prev, res.data.data.message]);
      setReplyText('');
      pushToast('Reply sent to support team.');
    } catch (err) {
      pushToast(extractApiError(err, 'Could not send reply.'), 'error');
    } finally {
      setReplying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="customer-card p-5">
        <h1 className="text-lg font-bold text-slate-900">Disputes & Support Tickets</h1>
        <p className="text-xs text-slate-500">
          Raise an order dispute, submit photo/document evidence, and track support resolutions.
        </p>

        <form onSubmit={handleCreateTicket} className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'DISPUTE' | 'SUPPORT' | 'BUG_REPORT')}
            className="customer-input rounded-xl px-3 py-2.5 text-xs"
          >
            <option value="DISPUTE">Order / Buyer Dispute</option>
            <option value="SUPPORT">Account Support</option>
            <option value="BUG_REPORT">Report Platform Bug</option>
          </select>

          <select
            value={disputeType}
            disabled={type !== 'DISPUTE'}
            onChange={(e) => setDisputeType(e.target.value)}
            className="customer-input rounded-xl px-3 py-2.5 text-xs disabled:opacity-50"
          >
            {DISPUTE_TYPES.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>

          <select
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            className="customer-input rounded-xl px-3 py-2.5 text-xs"
          >
            <option value="">Link to Order (optional)</option>
            {orders.map((o) => (
              <option key={o._id} value={o._id}>
                #{o.orderNumber} · {o.listingId?.title || 'Order'}
              </option>
            ))}
          </select>

          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH')}
            className="customer-input rounded-xl px-3 py-2.5 text-xs"
          >
            <option value="LOW">Priority: Low</option>
            <option value="MEDIUM">Priority: Medium</option>
            <option value="HIGH">Priority: High</option>
          </select>

          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Ticket subject (e.g. Damaged item delivered)"
            required
            className="customer-input rounded-xl px-3.5 py-2.5 text-xs sm:col-span-2 lg:col-span-4"
          />

          <textarea
            rows={3}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the issue clearly including dates, order reference, or seller interactions..."
            className="customer-input rounded-xl px-3.5 py-2.5 text-xs sm:col-span-2 lg:col-span-4"
          />

          <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2 lg:col-span-4">
            <div className="flex flex-wrap items-center gap-2">
              <label className="customer-btn-secondary inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold">
                <FileUp className="h-3.5 w-3.5" />
                {uploading ? 'Uploading...' : 'Attach Evidence'}
                <input
                  type="file"
                  accept="image/*,.pdf"
                  disabled={uploading}
                  className="hidden"
                  onChange={(e) => handleUploadEvidence(e.target.files?.[0])}
                />
              </label>
              {attachments.map((url, idx) => (
                <span
                  key={`${url}-${idx}`}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600"
                >
                  <Paperclip className="h-3 w-3" /> Attachment {idx + 1}
                </span>
              ))}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="customer-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {submitting ? 'Submitting...' : 'Submit Ticket'}
            </button>
          </div>
        </form>
      </div>

      {error && <ErrorRetryBanner message={error} onRetry={loadDisputes} />}

      {loading ? (
        <div className="customer-card p-6">
          <SkeletonBlock theme="customer" className="h-56 w-full" />
        </div>
      ) : tickets.length === 0 ? (
        <EmptyStateCard
          icon={ShieldAlert}
          title="No disputes or support tickets."
          subtitle="If you run into a delivery issue, payment question, or item discrepancy, submit a ticket above."
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="customer-card divide-y divide-slate-100 overflow-hidden lg:col-span-5">
            {tickets.map((t) => {
              const selected = activeTicket?._id === t._id;
              return (
                <button
                  key={t._id}
                  type="button"
                  onClick={() => setActiveTicket(t)}
                  className={`flex w-full flex-col gap-1.5 p-4 text-left transition ${
                    selected ? 'bg-rose-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-400">#{t.ticketNumber}</span>
                    <StatusBadge label={t.status.replace(/_/g, ' ')} tone={ticketTone(t.status)} />
                  </div>
                  <p className="text-xs font-bold text-slate-900">{t.subject}</p>
                  <p className="line-clamp-2 text-[11px] text-slate-500">{t.description}</p>
                </button>
              );
            })}
          </div>

          <div className="customer-card flex h-[480px] flex-col overflow-hidden lg:col-span-7">
            {!activeTicket ? (
              <div className="flex flex-1 items-center justify-center p-6 text-xs text-slate-500">
                Select a ticket on the left to inspect conversation updates.
              </div>
            ) : (
              <>
                <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-900">{activeTicket.subject}</p>
                      <p className="text-[11px] text-slate-500">
                        #{activeTicket.ticketNumber} · Priority: {activeTicket.priority}
                      </p>
                    </div>
                    <StatusBadge
                      label={activeTicket.status.replace(/_/g, ' ')}
                      tone={ticketTone(activeTicket.status)}
                    />
                  </div>
                  {activeTicket.attachments && activeTicket.attachments.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {activeTicket.attachments.map((att, idx) => (
                        <a
                          key={att}
                          href={resolveMediaUrl(att)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:underline"
                        >
                          <Paperclip className="h-3 w-3" /> Evidence {idx + 1}
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto p-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    <p className="mb-1 text-[10px] font-bold uppercase text-slate-400">Initial Report</p>
                    {activeTicket.description}
                  </div>

                  {loadingThread ? (
                    <SkeletonBlock theme="customer" className="h-24 w-full" />
                  ) : (
                    threadMessages.map((m) => {
                      const isAdmin = m.senderRole === 'ADMIN' || m.senderRole === 'SUPER_ADMIN';
                      return (
                        <div key={m._id} className={`flex ${isAdmin ? 'justify-start' : 'justify-end'}`}>
                          <div
                            className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs ${
                              isAdmin
                                ? 'border border-slate-200 bg-white text-slate-800'
                                : 'bg-rose-600 text-white'
                            }`}
                          >
                            <p className="mb-0.5 text-[10px] font-bold opacity-75">
                              {isAdmin ? 'SWAYYSL Support' : 'You'}
                            </p>
                            <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                            <p className="mt-1 text-[10px] opacity-70">
                              {new Date(m.createdAt).toLocaleString('en-IN', {
                                day: 'numeric',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form onSubmit={handleSendReply} className="flex gap-2 border-t border-slate-100 p-3">
                  <input
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    disabled={activeTicket.status === 'CLOSED'}
                    placeholder={
                      activeTicket.status === 'CLOSED'
                        ? 'This ticket is closed.'
                        : 'Write a follow-up to support...'
                    }
                    className="customer-input flex-1 rounded-xl px-3.5 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={replying || !replyText.trim() || activeTicket.status === 'CLOSED'}
                    className="customer-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" /> Reply
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
