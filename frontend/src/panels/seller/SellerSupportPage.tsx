import { useEffect, useState } from 'react';
import {
  BookOpen,
  HelpCircle,
  LifeBuoy,
  Paperclip,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import type { SupportMessageItem, SupportTicketItem } from '../../types/seller.types';

const FAQS = [
  {
    q: 'How long does listing moderation take?',
    a: 'Submitted ads are reviewed by SWAYYSL moderators promptly. Once approved, they go live immediately on the customer marketplace.',
  },
  {
    q: 'How do offers and reservations work?',
    a: 'When you accept or negotiate an offer on negotiable listings, an automatic 48-hour hold prevents conflicting offers on the same unit until checkout completes or expires.',
  },
  {
    q: 'How do payouts work for checkout-enabled listings?',
    a: 'Once an order is marked Delivered, net earnings (after configured platform commission) move to Available Balance for UPI or bank payout.',
  },
  {
    q: 'What are the Pet listing policy guidelines?',
    a: 'Only lawful adoption listings with vet/vaccination details and pet accessories are allowed. Wildlife or prohibited animal trade is strictly banned.',
  },
];

export function SellerSupportPage() {
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [faqSearch, setFaqSearch] = useState('');

  const [type, setType] = useState<'SUPPORT' | 'BUG_REPORT' | 'DISPUTE'>('SUPPORT');
  const [category, setCategory] = useState('Listings & Moderation');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('MEDIUM');
  const [attachments, setAttachments] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Thread Drawer
  const [threadTicket, setThreadTicket] = useState<SupportTicketItem | null>(null);
  const [threadMessages, setThreadMessages] = useState<SupportMessageItem[]>([]);
  const [replyText, setReplyText] = useState('');

  const loadTickets = async () => {
    const res = await sellerApi.getSupportTickets();
    setTickets(res.data.data.tickets || []);
  };

  useEffect(() => {
    loadTickets();
  }, []);

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await sellerApi.uploadSupportAttachment(file);
    setAttachments((prev) => [...prev, res.data.data.url]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setSubmitting(true);
    try {
      await sellerApi.createSupportTicket({
        type,
        category,
        subject,
        description,
        priority,
        attachments,
      });
      setSubject('');
      setDescription('');
      setAttachments([]);
      setFeedback('Support ticket submitted! Open any ticket to reply in real time.');
      await loadTickets();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Failed to submit ticket.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openThread = async (ticket: SupportTicketItem) => {
    const res = await sellerApi.getSupportTicketThread(ticket._id);
    setThreadTicket(res.data.data.ticket);
    setThreadMessages(res.data.data.messages || []);
  };

  const handlePostReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!threadTicket || !replyText.trim()) return;
    await sellerApi.replySupportTicket(threadTicket._id, { body: replyText.trim() });
    setReplyText('');
    await openThread(threadTicket);
    await loadTickets();
  };

  const filteredFaqs = FAQS.filter(
    (f) =>
      f.q.toLowerCase().includes(faqSearch.toLowerCase()) ||
      f.a.toLowerCase().includes(faqSearch.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Help Center, Disputes &amp; Support</h2>
        <p className="text-sm text-slate-500">
          Browse FAQs, safety tips, selling guidelines, or track interactive dispute &amp; support
          threads.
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

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-6">
          <div className="seller-card space-y-4 p-6">
            <h3 className="flex items-center gap-2 text-base font-bold text-gray-900">
              <HelpCircle className="h-5 w-5 text-orange-500" /> Frequently Asked Questions
            </h3>
            <div className="relative">
              <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={faqSearch}
                onChange={(e) => setFaqSearch(e.target.value)}
                placeholder="Search FAQs..."
                className="seller-input w-full rounded-xl py-2 pr-3 pl-9 text-sm"
              />
            </div>
            <div className="space-y-3">
              {filteredFaqs.map((faq) => (
                <div key={faq.q} className="rounded-xl border border-slate-100 bg-slate-50 p-3.5">
                  <p className="text-sm font-bold text-gray-900">{faq.q}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{faq.a}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="seller-card space-y-2 p-5">
              <h4 className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
                <ShieldCheck className="h-4 w-4 text-orange-500" /> Seller Safety Tips
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-600">
                <li>• Meet in well-lit public places for handovers.</li>
                <li>• Never share OTPs or scan QR codes to receive money.</li>
                <li>• Keep negotiation history inside SWAYYSL chat.</li>
              </ul>
            </div>

            <div className="seller-card space-y-2 p-5">
              <h4 className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
                <BookOpen className="h-4 w-4 text-orange-500" /> Selling Guidelines
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-600">
                <li>• Upload crisp genuine photos of your item.</li>
                <li>• Mention accurate condition, defects, and bill status.</li>
                <li>• Comply with local laws and Pets policy.</li>
              </ul>
            </div>
          </div>
        </div>

        {/* Submit & History */}
        <div className="space-y-6 lg:col-span-6">
          <form onSubmit={handleSubmit} className="seller-card space-y-4 p-6">
            <h3 className="flex items-center gap-2 text-base font-bold text-gray-900">
              <LifeBuoy className="h-5 w-5 text-orange-500" /> Create Ticket or Dispute
            </h3>

            <div className="grid gap-3 sm:grid-cols-2">
              <select
                value={type}
                onChange={(e) => setType(e.target.value as 'SUPPORT' | 'BUG_REPORT' | 'DISPUTE')}
                className="seller-input rounded-xl px-3 py-2 text-xs font-semibold"
              >
                <option value="SUPPORT">General Support</option>
                <option value="BUG_REPORT">Report a Problem</option>
                <option value="DISPUTE">Submit Complaint / Dispute</option>
              </select>

              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH')}
                className="seller-input rounded-xl px-3 py-2 text-xs font-semibold"
              >
                <option value="LOW">Low Priority</option>
                <option value="MEDIUM">Medium Priority</option>
                <option value="HIGH">High Priority</option>
              </select>
            </div>

            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Category"
              className="seller-input w-full rounded-xl px-3.5 py-2 text-sm"
            />
            <input
              type="text"
              required
              minLength={4}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief subject..."
              className="seller-input w-full rounded-xl px-3.5 py-2 text-sm"
            />
            <textarea
              required
              minLength={10}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe order ID, listing details, or concern..."
              className="seller-input w-full rounded-xl p-3 text-sm"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="seller-btn-secondary inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold">
                <Paperclip className="h-3.5 w-3.5" /> Attach Proof ({attachments.length})
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  onChange={handleUploadAttachment}
                  className="hidden"
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="seller-btn-primary rounded-xl px-5 py-2.5 text-xs font-bold"
              >
                {submitting ? 'Submitting...' : 'Submit Ticket'}
              </button>
            </div>
          </form>

          <div className="seller-card space-y-3 p-6">
            <h3 className="text-base font-bold text-gray-900">My Tickets &amp; Resolution History</h3>
            {tickets.length === 0 ? (
              <p className="text-xs text-slate-500">No support tickets submitted yet.</p>
            ) : (
              tickets.map((t) => (
                <button
                  key={t._id}
                  type="button"
                  onClick={() => openThread(t)}
                  className="block w-full rounded-xl border border-slate-100 p-3 text-left text-xs transition hover:border-orange-300"
                >
                  <div className="flex items-center justify-between font-bold text-gray-900">
                    <span>
                      {t.ticketNumber} · {t.subject}
                    </span>
                    <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-700">
                      {t.status}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-1 text-slate-600">{t.description}</p>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Threaded Conversation Modal */}
      {threadTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="seller-card flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-gray-900">
                  {threadTicket.ticketNumber} · {threadTicket.subject}
                </h3>
                <p className="text-xs text-orange-600">Status: {threadTicket.status}</p>
              </div>
              <button type="button" onClick={() => setThreadTicket(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            <div className="my-4 flex-1 space-y-3 overflow-y-auto">
              {threadMessages.map((m) => (
                <div
                  key={m._id}
                  className={`rounded-xl p-3 text-xs ${
                    m.senderRole === 'SELLER'
                      ? 'bg-orange-50 text-gray-900'
                      : 'border border-emerald-200 bg-emerald-50 text-emerald-900'
                  }`}
                >
                  <p className="font-bold">
                    {m.senderRole} · {new Date(m.createdAt).toLocaleString()}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
                  {(m.attachments || []).map((url) => (
                    <a
                      key={url}
                      href={resolveMediaUrl(url)}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 block text-orange-700 underline"
                    >
                      View Attachment
                    </a>
                  ))}
                </div>
              ))}
            </div>

            <form onSubmit={handlePostReply} className="flex gap-2 border-t border-slate-100 pt-3">
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                required
                placeholder="Write a follow-up message..."
                className="seller-input flex-1 rounded-xl px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="seller-btn-primary inline-flex items-center gap-1 rounded-xl px-4 py-2 text-xs font-bold"
              >
                <Send className="h-3.5 w-3.5" /> Reply
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
