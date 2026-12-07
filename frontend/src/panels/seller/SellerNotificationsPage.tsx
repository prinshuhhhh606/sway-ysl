import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { CardListSkeleton } from '../../components/common/SkeletonLoader';
import type { NotificationItem } from '../../types/seller.types';

const NOTIFICATION_CATEGORIES = [
  { key: 'ALL', label: 'All' },
  { key: 'LISTINGS', label: 'Listings' },
  { key: 'OFFERS', label: 'Offers' },
  { key: 'MESSAGES', label: 'Messages' },
  { key: 'ORDERS', label: 'Orders' },
  { key: 'PAYMENTS', label: 'Payments' },
  { key: 'SECURITY', label: 'Security' },
  { key: 'SYSTEM', label: 'Platform' },
];

export function SellerNotificationsPage() {
  const { refreshBadges, onIncomingNotification } = useSellerSocket();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [category, setCategory] = useState('ALL');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await sellerApi.getNotifications('ALL', {
        category,
        unreadOnly: unreadOnly ? 'true' : undefined,
        page,
      });
      setItems(res.data.data.items || []);
      setPages(res.data.data.pagination?.pages || 1);
    } finally {
      setLoading(false);
    }
  }, [category, unreadOnly, page]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    return onIncomingNotification(() => {
      loadNotifications();
    });
  }, [onIncomingNotification, loadNotifications]);

  const handleMarkRead = async (id: string) => {
    await sellerApi.markNotificationRead(id);
    setItems((prev) => prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)));
    refreshBadges();
  };

  const handleDelete = async (id: string) => {
    await sellerApi.deleteNotification(id);
    setItems((prev) => prev.filter((n) => n._id !== id));
    refreshBadges();
  };

  const handleMarkAllRead = async () => {
    await sellerApi.markAllNotificationsRead();
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    refreshBadges();
  };

  const handleClearRead = async () => {
    await sellerApi.clearReadNotifications();
    await loadNotifications();
    refreshBadges();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Notifications Center</h2>
          <p className="text-sm text-slate-500">
            Real-time alerts across offers, enquiries, listings, payouts &amp; security events.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setUnreadOnly((u) => !u)}
            className={`rounded-xl border px-3.5 py-2 text-xs font-semibold ${
              unreadOnly
                ? 'border-orange-500 bg-orange-50 text-orange-700'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            Unread Only
          </button>
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
          >
            <CheckCheck className="h-4 w-4 text-orange-600" />
            <span>Mark all read</span>
          </button>
          <button
            type="button"
            onClick={handleClearRead}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-red-600"
          >
            <Trash2 className="h-4 w-4" />
            <span>Clear Read</span>
          </button>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {NOTIFICATION_CATEGORIES.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => {
              setCategory(f.key);
              setPage(1);
            }}
            className={`shrink-0 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
              category === f.key
                ? 'border-orange-500 bg-orange-500 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:border-orange-300'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="seller-card divide-y divide-slate-100">
        {loading ? (
          <div className="p-4">
            <CardListSkeleton rows={5} theme="seller" />
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <Bell className="mx-auto h-9 w-9 text-slate-300" />
            <p className="mt-3 text-sm font-bold text-gray-900">You&apos;re all caught up</p>
          </div>
        ) : (
          items.map((n) => (
            <div
              key={n._id}
              className={`flex flex-wrap items-start justify-between gap-3 p-4 ${
                !n.isRead ? 'bg-orange-50/40' : ''
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  {!n.isRead && <span className="h-2 w-2 rounded-full bg-orange-500" />}
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                    {n.type}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {new Date(n.createdAt).toLocaleString('en-IN')}
                  </span>
                </div>
                <p className="text-sm font-bold text-gray-900">{n.title}</p>
                <p className="text-xs text-slate-600">{n.body}</p>
              </div>
              <div className="flex items-center gap-2">
                {n.link && (
                  <Link
                    to={n.link}
                    className="seller-btn-secondary rounded-lg px-3 py-1.5 text-xs font-semibold"
                  >
                    Open
                  </Link>
                )}
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => handleMarkRead(n._id)}
                    className="seller-btn-primary rounded-lg px-3 py-1.5 text-xs font-bold"
                  >
                    Mark Read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(n._id)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-center gap-2 text-xs font-semibold">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="seller-btn-secondary rounded-lg px-3 py-1.5 disabled:opacity-40"
          >
            Previous
          </button>
          <span>
            Page {page} of {pages}
          </span>
          <button
            type="button"
            disabled={page >= pages}
            onClick={() => setPage((p) => p + 1)}
            className="seller-btn-secondary rounded-lg px-3 py-1.5 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
