import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, ExternalLink, Trash2 } from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { usePageMeta } from '../../utils/usePageMeta';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import {
  ConfirmModal,
  EmptyStateCard,
  ErrorRetryBanner,
  StatusBadge,
  extractApiError,
  useCustomerToast,
} from '../../components/customer/CustomerUi';
import type { NotificationItem } from '../../types/seller.types';

const CATEGORIES = ['ALL', 'LISTINGS', 'MESSAGES', 'OFFERS', 'ORDERS', 'PAYMENTS', 'SECURITY', 'SYSTEM'];

export function CustomerNotificationsPage() {
  usePageMeta({
    title: 'Notifications · SWAYYSL',
    description: 'Stay up to date on messages, price drops, offers, and order milestones.',
  });

  const { pushToast } = useCustomerToast();
  const { refreshBadges, onIncomingNotification } = useSellerSocket();

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [category, setCategory] = useState('ALL');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const loadNotifications = useCallback(async () => {
    setError('');
    try {
      const res = await sellerApi.getNotifications('ALL', {
        category: category === 'ALL' ? undefined : category,
        unreadOnly: unreadOnly ? 'true' : undefined,
      });
      setItems(res.data.data.items || []);
      setUnreadCount(res.data.data.unreadCount || 0);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load notifications.'));
    } finally {
      setLoading(false);
    }
  }, [category, unreadOnly]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    return onIncomingNotification(() => {
      loadNotifications();
    });
  }, [onIncomingNotification, loadNotifications]);

  const handleMarkRead = async (id: string) => {
    try {
      await sellerApi.markNotificationRead(id);
      setItems((prev) => prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
      refreshBadges();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not mark notification as read.'), 'error');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await sellerApi.markAllNotificationsRead();
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      pushToast('All notifications marked as read.');
      refreshBadges();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not mark notifications read.'), 'error');
    }
  };

  const handleDeleteOne = async (id: string) => {
    try {
      await sellerApi.deleteNotification(id);
      setItems((prev) => prev.filter((n) => n._id !== id));
      refreshBadges();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not delete notification.'), 'error');
    }
  };

  const handleConfirmClearRead = async () => {
    setClearing(true);
    try {
      await sellerApi.clearReadNotifications();
      setClearModalOpen(false);
      pushToast('Cleared all read notifications.');
      await loadNotifications();
      refreshBadges();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not clear read notifications.'), 'error');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="customer-card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Notifications</h1>
          <p className="text-xs text-slate-500">
            {unreadCount > 0
              ? `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}`
              : 'You are caught up on all alerts.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setUnreadOnly((v) => !v)}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              unreadOnly
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            Unread only
          </button>
          <button
            type="button"
            disabled={unreadCount === 0}
            onClick={handleMarkAllRead}
            className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <CheckCheck className="h-3.5 w-3.5 text-rose-600" /> Mark all read
          </button>
          <button
            type="button"
            onClick={() => setClearModalOpen(true)}
            className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-red-600"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear Read
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
              category === cat
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {error && <ErrorRetryBanner message={error} onRetry={loadNotifications} />}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="customer-card p-5">
              <SkeletonBlock theme="customer" className="h-14 w-full" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyStateCard
          icon={Bell}
          title="No notifications in this view."
          subtitle="Price alerts, saved search matches, offer updates, and seller replies will show up here."
        />
      ) : (
        <div className="space-y-2.5">
          {items.map((n) => (
            <div
              key={n._id}
              className={`customer-card flex flex-wrap items-start justify-between gap-4 p-4 transition ${
                !n.isRead ? 'border-rose-200/80 bg-rose-50/30' : ''
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {!n.isRead && <span className="h-2 w-2 rounded-full bg-rose-600" />}
                  <h2 className="text-sm font-bold text-slate-900">{n.title}</h2>
                  {n.category && <StatusBadge label={n.category} tone="neutral" />}
                </div>
                <p className="text-xs leading-relaxed text-slate-600">{n.body}</p>
                <p className="text-[11px] text-slate-400">
                  {new Date(n.createdAt).toLocaleString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {n.link && (
                  <Link
                    to={n.link}
                    onClick={() => {
                      if (!n.isRead) handleMarkRead(n._id);
                    }}
                    className="customer-btn-secondary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
                  >
                    Open <ExternalLink className="h-3 w-3" />
                  </Link>
                )}
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => handleMarkRead(n._id)}
                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Mark Read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDeleteOne(n._id)}
                  title="Delete notification"
                  className="rounded-xl p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmModal
        open={clearModalOpen}
        title="Clear Read Notifications"
        description="Remove all read notifications from your history? Unread alerts will remain intact."
        confirmLabel="Clear Read"
        loading={clearing}
        onConfirm={handleConfirmClearRead}
        onCancel={() => setClearModalOpen(false)}
      />
    </div>
  );
}
