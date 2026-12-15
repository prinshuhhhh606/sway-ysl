import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookOpen, HelpCircle, MessageSquare, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { marketplaceApi, type CmsPageItem } from '../../api/marketplace.api';
import { usePageMeta } from '../../utils/usePageMeta';
import type { SupportTicketItem } from '../../types/seller.types';

export function HelpCenterPage() {
  usePageMeta({
    title: 'Help Center, Guides & Support · SWAYYSL',
    description: 'Search buying & selling guides, FAQs, platform policies and raise tracked support tickets.',
  });

  const [searchParams, setSearchParams] = useSearchParams();
  const activeSlug = searchParams.get('slug') || 'faq';
  const { isAuthenticated } = useAuth();

  const [pages, setPages] = useState<CmsPageItem[]>([]);
  const [selectedPage, setSelectedPage] = useState<CmsPageItem | null>(null);
  const [faqFilter, setFaqFilter] = useState('');
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);

  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<'SUPPORT' | 'DISPUTE'>('SUPPORT');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    marketplaceApi.getCmsPages().then((res) => setPages(res.data.data.pages || [])).catch(() => {});
  }, []);

  useEffect(() => {
    marketplaceApi
      .getCmsPage(activeSlug)
      .then((res) => setSelectedPage(res.data.data.page))
      .catch(() => setSelectedPage(null));
  }, [activeSlug]);

  const loadTickets = async () => {
    if (!isAuthenticated) return;
    const res = await marketplaceApi.getCustomerDisputes().catch(() => null);
    if (res?.data?.data?.tickets) setTickets(res.data.data.tickets);
  };

  useEffect(() => {
    loadTickets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      const res = await marketplaceApi.createCustomerDispute({
        type,
        category: type === 'DISPUTE' ? 'Order Dispute' : 'Customer Help',
        subject: subject.trim(),
        description: description.trim(),
      });
      setSubject('');
      setDescription('');
      setFeedback(`Created ticket ${res.data.data.ticket.ticketNumber}. Track updates below or inside Buyer Hub.`);
      await loadTickets();
    } catch {
      setFeedback('Could not submit support ticket. Please verify details and try again.');
    }
  };

  const filteredPages = pages.filter(
    (p) =>
      !faqFilter.trim() ||
      p.title.toLowerCase().includes(faqFilter.toLowerCase()) ||
      p.summary.toLowerCase().includes(faqFilter.toLowerCase())
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-10 sm:px-6">
      <div className="market-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <HelpCircle className="h-8 w-8 text-[var(--color-primary)]" />
            <div>
              <h1 className="font-serif-display text-2xl font-bold">Help Center &amp; Marketplace Guides</h1>
              <p className="text-xs text-[var(--color-text-muted)]">
                Browse CMS-managed FAQs, buying/selling guides, policies or open a tracked support request.
              </p>
            </div>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute top-2.5 left-3 h-4 w-4 text-[var(--color-text-subtle)]" />
            <input
              type="text"
              value={faqFilter}
              onChange={(e) => setFaqFilter(e.target.value)}
              placeholder="Search topics & guides..."
              className="market-input w-full rounded-full py-2 pr-3 pl-9 text-xs"
            />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          {filteredPages.map((p) => (
            <button
              key={p.slug}
              type="button"
              onClick={() => setSearchParams({ slug: p.slug })}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                activeSlug === p.slug ? 'btn-primary' : 'btn-soft'
              }`}
            >
              {p.title}
            </button>
          ))}
        </div>
      </div>

      {selectedPage && (
        <article className="market-card space-y-3 p-6">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--color-primary)]">
            <BookOpen className="h-4 w-4" /> {selectedPage.category}
          </div>
          <h2 className="font-serif-display text-2xl font-bold">{selectedPage.title}</h2>
          <p className="text-sm font-medium text-[var(--color-text-muted)]">{selectedPage.summary}</p>
          <div className="whitespace-pre-line rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-input)] p-5 text-sm leading-relaxed">
            {selectedPage.content}
          </div>
        </article>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="market-card space-y-4 p-6 lg:col-span-6">
          <h2 className="font-serif-display flex items-center gap-2 text-lg font-bold">
            <MessageSquare className="h-5 w-5 text-[var(--color-primary)]" /> Contact Support / Open Dispute
          </h2>
          {!isAuthenticated ? (
            <p className="text-xs text-[var(--color-text-muted)]">
              Please <Link to="/login" className="font-bold text-[var(--color-primary)] underline">Sign In</Link> to raise a customer ticket.
            </p>
          ) : (
            <form onSubmit={handleSubmitTicket} className="space-y-3 text-xs">
              {feedback && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">
                  {feedback}
                </div>
              )}
              <select
                value={type}
                onChange={(e) => setType(e.target.value as 'SUPPORT' | 'DISPUTE')}
                className="market-input w-full rounded-xl px-3 py-2"
              >
                <option value="SUPPORT">General Customer Support</option>
                <option value="DISPUTE">Order / Payment / Seller Dispute</option>
              </select>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject (e.g. Need help with order or seller response)"
                className="market-input w-full rounded-xl px-3 py-2"
              />
              <textarea
                required
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Include order ID, listing details or issue summary..."
                className="market-input w-full rounded-xl px-3 py-2"
              />
              <button type="submit" className="btn-primary rounded-full px-5 py-2 font-bold">
                Submit Support Ticket
              </button>
            </form>
          )}
        </div>

        <div className="market-card space-y-3 p-6 lg:col-span-6">
          <h2 className="font-serif-display text-lg font-bold">My Recent Support Tickets</h2>
          {!isAuthenticated ? (
            <p className="text-xs text-[var(--color-text-muted)]">Sign in to inspect your ticket history.</p>
          ) : tickets.length === 0 ? (
            <p className="text-xs text-[var(--color-text-muted)]">No open customer support tickets.</p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {tickets.map((t) => (
                <div key={t._id} className="rounded-xl border border-[var(--color-border)] p-3">
                  <div className="flex items-center justify-between font-bold">
                    <span>{t.ticketNumber} · {t.subject}</span>
                    <span className="rounded-full bg-[var(--color-surface-soft)] px-2.5 py-0.5 text-[10px] text-[var(--color-primary)]">
                      {t.status}
                    </span>
                  </div>
                  <p className="mt-1 text-[var(--color-text-muted)]">{t.description}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
