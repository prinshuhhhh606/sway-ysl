import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Bell,
  CheckCircle2,
  FileText,
  Handshake,
  Heart,
  MessageSquare,
  Mic,
  PlusCircle,
  Search,
  Send,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  XCircle,
} from 'lucide-react';
import { authApi } from '../../api/auth.api';
import { sellerApi } from '../../api/seller.api';
import { marketplaceApi } from '../../api/marketplace.api';
import { useAuth } from '../../context/AuthContext';
import { ProductCard } from '../../components/public/ProductCard';
import { CardListSkeleton, SkeletonBlock } from '../../components/common/SkeletonLoader';
import { usePageMeta } from '../../utils/usePageMeta';
import type {
  ConversationItem,
  InvoiceData,
  ListingItem,
  MessageItem,
  NotificationItem,
  OfferItem,
  OrderItem,
  SupportTicketItem,
} from '../../types/seller.types';

type HubTab = 'overview' | 'wishlist' | 'chats' | 'orders' | 'offers' | 'disputes' | 'notifications';

export function BuyerDashboardPage() {
  usePageMeta({
    title: 'Customer Hub · SWAYYSL',
    description: 'Manage your wishlist, price drop alerts, chats, orders, price offers, and disputes.',
  });

  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = (searchParams.get('tab') as HubTab) || 'overview';

  const [tab, setTab] = useState<HubTab>(tabParam);
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [wishlist, setWishlist] = useState<ListingItem[]>([]);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState('');
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [replyText, setReplyText] = useState('');
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [offers, setOffers] = useState<OfferItem[]>([]);
  const [disputes, setDisputes] = useState<SupportTicketItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [invoiceModal, setInvoiceModal] = useState<InvoiceData | null>(null);

  useEffect(() => {
    setTab(tabParam);
  }, [tabParam]);

  const loadBuyerData = async () => {
    try {
      const [sumRes, convRes, ordRes, offRes, wishRes, dispRes, notifRes] = await Promise.all([
        authApi.getBuyerDashboard(),
        sellerApi.getConversations({ role: 'buyer' }).catch(() => null),
        sellerApi.getBuyerOrders().catch(() => null),
        sellerApi.getBuyerOffers().catch(() => null),
        marketplaceApi.getWishlist().catch(() => null),
        marketplaceApi.getCustomerDisputes().catch(() => null),
        sellerApi.getNotifications('ALL').catch(() => null),
      ]);
      setSummary(sumRes.data.data.summary);
      const convList = convRes?.data?.data?.conversations || [];
      setConversations(convList);
      if (!activeConvId && convList.length > 0) setActiveConvId(convList[0]._id);
      setOrders(ordRes?.data?.data?.orders || []);
      setOffers(offRes?.data?.data?.offers || []);
      setWishlist(wishRes?.data?.data?.items || []);
      setDisputes(dispRes?.data?.data?.tickets || []);
      setNotifications(notifRes?.data?.data?.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBuyerData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!activeConvId) return;
    sellerApi
      .getConversationMessages(activeConvId)
      .then((res) => setMessages(res.data.data.messages || []))
      .catch(() => setMessages([]));
  }, [activeConvId]);

  const runBuyerAction = async (fn: () => Promise<void>, successMessage?: string) => {
    setErrorMsg('');
    try {
      await fn();
      if (successMessage) setFeedback(successMessage);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Action failed. Please try again.';
      setErrorMsg(msg);
      setFeedback('');
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || !replyText.trim()) return;
    await runBuyerAction(async () => {
      const res = await sellerApi.sendMessage({
        conversationId: activeConvId,
        text: replyText.trim(),
      });
      setMessages((prev) => [...prev, res.data.data.message]);
      setReplyText('');
    });
  };

  const switchTab = (next: HubTab) => {
    setTab(next);
    setSearchParams(next === 'overview' ? {} : { tab: next });
  };

  const cards = [
    { label: 'Saved Wishlist', value: wishlist.length || summary.favouritesCount || 0, icon: Heart, tab: 'wishlist' as HubTab },
    { label: 'Active Chats', value: conversations.length || summary.activeChatsCount || 0, icon: MessageSquare, tab: 'chats' as HubTab },
    { label: 'Orders & Invoices', value: orders.length, icon: ShoppingBag, tab: 'orders' as HubTab },
    { label: 'Notifications', value: notifications.filter((n) => !n.isRead).length, icon: Bell, tab: 'notifications' as HubTab },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-3xl font-bold text-[var(--color-text)]">
            Customer Hub
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Welcome, {user?.name}. Manage wishlist price alerts, orders, chats, offers, and disputes.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/saved-searches" className="btn-soft inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold">
            <Search className="h-3.5 w-3.5 text-[var(--color-primary)]" /> Saved Searches
          </Link>
          <Link to="/become-seller" className="btn-soft inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold">
            <PlusCircle className="h-3.5 w-3.5 text-emerald-600" /> Seller Studio
          </Link>
          <Link to="/voice-assistant" className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold">
            <Mic className="h-3.5 w-3.5" /> Voice Assistant
          </Link>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {feedback}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => switchTab(card.tab)}
              className="market-card p-5 text-left transition hover:-translate-y-0.5 hover:border-[var(--color-primary)]"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--color-text-muted)]">{card.label}</span>
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              {loading ? (
                <SkeletonBlock className="mt-3 h-8 w-16" />
              ) : (
                <p className="mt-2.5 text-3xl font-bold text-[var(--color-text)]">{card.value}</p>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['overview', 'Overview'],
            ['wishlist', `Wishlist (${wishlist.length})`],
            ['chats', `Messages (${conversations.length})`],
            ['orders', `Orders (${orders.length})`],
            ['offers', `Offers (${offers.length})`],
            ['disputes', `Disputes & Tickets (${disputes.length})`],
            ['notifications', `Alerts (${notifications.length})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => switchTab(k)}
            className={`rounded-full px-4 py-2 text-xs font-semibold ${tab === k ? 'btn-primary' : 'btn-soft'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* WISHLIST TAB */}
      {tab === 'wishlist' && (
        <div className="market-card p-6">
          <h2 className="font-serif-display mb-4 text-lg font-bold">My Wishlist &amp; Watchlist</h2>
          {wishlist.length === 0 ? (
            <p className="text-sm text-[var(--color-text-muted)]">No saved items yet. Tap the heart icon on any product to track availability &amp; price drops.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {wishlist.map((w) => (
                <ProductCard key={w._id} item={w} initialFavourited onWishlistChange={loadBuyerData} />
              ))}
            </div>
          )}
        </div>
      )}

      {/* CHATS & OVERVIEW */}
      {(tab === 'overview' || tab === 'chats') && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="market-card p-5 lg:col-span-7">
            <h2 className="font-serif-display text-lg font-bold">My Seller Chats</h2>
            {conversations.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--color-text-muted)]">No enquiries sent yet.</p>
            ) : (
              <div className="mt-4 grid gap-4 sm:grid-cols-12">
                <div className="space-y-2 sm:col-span-5">
                  {conversations.map((c) => (
                    <button
                      key={c._id}
                      type="button"
                      onClick={() => setActiveConvId(c._id)}
                      className={`w-full rounded-xl border p-2.5 text-left text-xs ${
                        c._id === activeConvId ? 'border-[var(--color-primary)] bg-[var(--color-surface-soft)]' : 'border-[var(--color-border)]'
                      }`}
                    >
                      <p className="truncate font-bold">{c.otherUser.name}</p>
                      <p className="truncate text-[var(--color-primary)]">{c.listing?.title}</p>
                    </button>
                  ))}
                </div>
                <div className="flex flex-col rounded-xl border border-[var(--color-border)] p-3 sm:col-span-7">
                  <div className="h-56 space-y-2 overflow-y-auto">
                    {messages.map((m) => {
                      const mine = m.senderId === user?.id;
                      return (
                        <div key={m._id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                          <span className={`rounded-xl px-3 py-1.5 text-xs ${mine ? 'btn-primary' : 'bg-[var(--color-surface-soft)]'}`}>
                            {m.text}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <form onSubmit={handleSendReply} className="mt-2 flex gap-2">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Reply to seller..."
                      className="market-input flex-1 rounded-full px-3 py-1.5 text-xs"
                    />
                    <button type="submit" className="btn-primary rounded-full p-2">
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>

          <div className="market-card p-5 lg:col-span-5">
            <h2 className="font-serif-display flex items-center gap-2 text-lg font-bold">
              <Handshake className="h-5 w-5 text-[var(--color-primary)]" /> Recent Price Offers
            </h2>
            <div className="mt-3 space-y-2.5">
              {offers.length === 0 ? (
                <p className="text-xs text-[var(--color-text-muted)]">No price offers submitted yet.</p>
              ) : (
                offers.slice(0, 5).map((off) => (
                  <div key={off._id} className="rounded-xl border border-[var(--color-border)] p-3 text-xs">
                    <div className="flex items-center justify-between font-bold">
                      <span className="truncate">{off.listingId?.title}</span>
                      <span className="text-[var(--color-primary)]">{off.status}</span>
                    </div>
                    <p className="mt-1 text-[var(--color-text-muted)]">
                      Offer: ₹{off.offeredPrice.toLocaleString('en-IN')}
                      {off.counterPrice ? ` · Counter: ₹${off.counterPrice.toLocaleString('en-IN')}` : ''}
                    </p>
                    {off.status === 'COUNTERED' && (
                      <div className="mt-2 flex gap-2">
                        <button type="button" onClick={() => runBuyerAction(async () => { await sellerApi.acceptOffer(off._id); await loadBuyerData(); }, 'Counter-offer accepted.')} className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 font-bold text-white">
                          <CheckCircle2 className="h-3 w-3" /> Accept Counter
                        </button>
                        <button type="button" onClick={() => runBuyerAction(async () => { await sellerApi.rejectOffer(off._id); await loadBuyerData(); }, 'Counter-offer declined.')} className="inline-flex items-center gap-1 rounded-full bg-red-600 px-3 py-1 font-bold text-white">
                          <XCircle className="h-3 w-3" /> Decline
                        </button>
                      </div>
                    )}
                    {off.status === 'PENDING' && (
                      <button type="button" onClick={() => runBuyerAction(async () => { await sellerApi.withdrawOffer(off._id); await loadBuyerData(); }, 'Offer withdrawn.')} className="mt-2 rounded-full border border-[var(--color-border)] px-3 py-1 font-semibold">
                        Withdraw
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ORDERS TAB */}
      {(tab === 'overview' || tab === 'orders') && (
        <div className="market-card p-6">
          <h2 className="font-serif-display mb-4 flex items-center gap-2 text-lg font-bold">
            <ShoppingBag className="h-5 w-5 text-[var(--color-primary)]" /> My Orders &amp; Invoices
          </h2>
          {loading ? (
            <CardListSkeleton rows={3} />
          ) : orders.length === 0 ? (
            <p className="text-sm text-[var(--color-text-muted)]">No orders placed yet.</p>
          ) : (
            <div className="space-y-3">
              {orders.map((ord) => (
                <div key={ord._id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] p-4 text-xs">
                  <div>
                    <p className="font-bold">
                      {ord.orderNumber} · ₹{ord.totalAmount.toLocaleString('en-IN')} ·{' '}
                      <span className="text-[var(--color-primary)]">{ord.status}</span> ({ord.paymentStatus})
                    </p>
                    <p className="mt-1 text-[var(--color-text-muted)]">{ord.listingId?.title}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => runBuyerAction(async () => {
                        const res = await sellerApi.getOrderInvoice(ord._id);
                        setInvoiceModal(res.data.data.invoice);
                      })}
                      className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-semibold"
                    >
                      <FileText className="h-3.5 w-3.5" /> Invoice
                    </button>
                    {['NEW', 'ACCEPTED', 'PROCESSING'].includes(ord.status) && (
                      <button
                        type="button"
                        onClick={() => runBuyerAction(async () => {
                          await marketplaceApi.cancelBuyerOrder(ord._id, 'Cancelled by customer');
                          await loadBuyerData();
                        }, `Order ${ord.orderNumber} cancelled.`)}
                        className="rounded-full bg-red-600 px-3 py-1.5 font-semibold text-white"
                      >
                        Cancel Order
                      </button>
                    )}
                    {ord.status === 'DELIVERED' && (
                      <button
                        type="button"
                        onClick={() => runBuyerAction(async () => {
                          await marketplaceApi.requestOrderReturn(ord._id, 'Customer requested return');
                          await loadBuyerData();
                        }, `Return requested for ${ord.orderNumber}.`)}
                        className="rounded-full bg-amber-600 px-3 py-1.5 font-semibold text-white"
                      >
                        Request Return
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => runBuyerAction(async () => {
                        await marketplaceApi.createCustomerDispute({
                          type: 'DISPUTE',
                          disputeType: 'ORDER_ISSUE',
                          subject: `Dispute for ${ord.orderNumber}`,
                          description: `Customer opened an issue review for order ${ord.orderNumber}.`,
                          orderId: ord._id,
                        });
                        switchTab('disputes');
                        await loadBuyerData();
                      }, `Dispute ticket opened for ${ord.orderNumber}.`)}
                      className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-semibold"
                    >
                      <ShieldAlert className="h-3.5 w-3.5 text-amber-600" /> Dispute
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* OFFERS TAB */}
      {tab === 'offers' && (
        <div className="market-card p-6">
          <h2 className="font-serif-display mb-4 text-lg font-bold">All Price Negotiations</h2>
          {offers.length === 0 ? (
            <p className="text-sm text-[var(--color-text-muted)]">No offers sent yet.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {offers.map((off) => (
                <div key={off._id} className="rounded-xl border border-[var(--color-border)] p-4 text-xs">
                  <div className="flex items-center justify-between font-bold">
                    <span>{off.listingId?.title}</span>
                    <span className="text-[var(--color-primary)]">{off.status}</span>
                  </div>
                  <p className="mt-1 text-[var(--color-text-muted)]">
                    Offered: ₹{off.offeredPrice.toLocaleString('en-IN')} · Listing: ₹{off.originalListingPrice.toLocaleString('en-IN')}
                  </p>
                  {off.status === 'COUNTERED' && (
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => runBuyerAction(async () => { await sellerApi.acceptOffer(off._id); await loadBuyerData(); }, 'Counter-offer accepted.')} className="rounded-full bg-emerald-600 px-3 py-1 font-bold text-white">Accept Counter (₹{off.counterPrice})</button>
                      <button type="button" onClick={() => runBuyerAction(async () => { await sellerApi.rejectOffer(off._id); await loadBuyerData(); }, 'Counter-offer rejected.')} className="rounded-full bg-red-600 px-3 py-1 font-bold text-white">Reject</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* DISPUTES & SUPPORT TAB */}
      {tab === 'disputes' && (
        <div className="market-card space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-serif-display text-lg font-bold">Disputes &amp; Support Tickets</h2>
            <Link to="/help" className="btn-primary rounded-full px-4 py-1.5 text-xs font-bold">
              + New Support / Dispute Ticket
            </Link>
          </div>
          {disputes.length === 0 ? (
            <p className="text-sm text-[var(--color-text-muted)]">No support tickets or disputes.</p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {disputes.map((d) => (
                <div key={d._id} className="rounded-xl border border-[var(--color-border)] p-3.5">
                  <div className="flex items-center justify-between font-bold">
                    <span>{d.ticketNumber} · {d.subject} ({d.type})</span>
                    <span className="text-[var(--color-primary)]">{d.status}</span>
                  </div>
                  <p className="mt-1 text-[var(--color-text-muted)]">{d.description}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* NOTIFICATIONS TAB */}
      {tab === 'notifications' && (
        <div className="market-card space-y-4 p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-serif-display text-lg font-bold">Notifications &amp; Price Alerts</h2>
            <button
              type="button"
              onClick={async () => {
                await sellerApi.markAllNotificationsRead();
                await loadBuyerData();
              }}
              className="btn-soft rounded-full px-3.5 py-1.5 text-xs font-semibold"
            >
              Mark All Read
            </button>
          </div>
          {notifications.length === 0 ? (
            <p className="text-sm text-[var(--color-text-muted)]">No notifications yet.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {notifications.map((n) => (
                <div
                  key={n._id}
                  className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                    n.isRead ? 'border-[var(--color-border)] opacity-75' : 'border-[var(--color-primary)] bg-[var(--color-surface-soft)]/50'
                  }`}
                >
                  <div>
                    <p className="font-bold">{n.title}</p>
                    <p className="text-[var(--color-text-muted)]">{n.body}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => sellerApi.markNotificationRead(n._id).then(loadBuyerData)}
                        className="btn-soft rounded-full px-2.5 py-1 font-semibold"
                      >
                        Read
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => sellerApi.deleteNotification(n._id).then(loadBuyerData)}
                      className="text-red-600 hover:opacity-80"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Invoice Modal */}
      {invoiceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="market-card w-full max-w-md space-y-3 p-6 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-2">
              <h3 className="text-sm font-bold">Invoice {invoiceModal.invoiceNumber}</h3>
              <button type="button" onClick={() => setInvoiceModal(null)} className="font-bold">Close</button>
            </div>
            <p><strong>Order:</strong> {invoiceModal.orderNumber} ({invoiceModal.orderStatus})</p>
            <p><strong>Item:</strong> {invoiceModal.itemTitle} x {invoiceModal.quantity}</p>
            <p><strong>Seller:</strong> {invoiceModal.sellerName} {invoiceModal.sellerGstNumber ? `· GST: ${invoiceModal.sellerGstNumber}` : ''}</p>
            <p><strong>Total Paid:</strong> ₹{invoiceModal.totalPaidByBuyer.toLocaleString('en-IN')} ({invoiceModal.paymentMethod})</p>
          </div>
        </div>
      )}
    </div>
  );
}
