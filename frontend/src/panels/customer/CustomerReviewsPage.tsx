import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Edit3, Package, Star, Trash2, X } from 'lucide-react';
import { marketplaceApi, type MyReviewResponse } from '../../api/marketplace.api';
import { sellerApi } from '../../api/seller.api';
import { usePageMeta } from '../../utils/usePageMeta';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import {
  ConfirmModal,
  EmptyStateCard,
  ErrorRetryBanner,
  StatusBadge,
  extractApiError,
  useCustomerToast,
} from '../../components/customer/CustomerUi';

type EligibleItem = MyReviewResponse['eligibleToReview'][number];
type ReviewRow = MyReviewResponse['reviews'][number];

function StarPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="inline-flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((num) => (
        <button
          key={num}
          type="button"
          onClick={() => onChange(num)}
          aria-label={`Rate ${num} star${num > 1 ? 's' : ''}`}
          className="p-0.5 text-amber-500 transition hover:scale-110"
        >
          <Star className={`h-4 w-4 ${num <= value ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} />
        </button>
      ))}
    </div>
  );
}

export function CustomerReviewsPage() {
  usePageMeta({
    title: 'My Reviews · SWAYYSL',
    description: 'Submit verified transaction reviews for sellers and manage your feedback history.',
  });

  const { pushToast } = useCustomerToast();
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [eligible, setEligible] = useState<EligibleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Write Review Modal
  const [writeTarget, setWriteTarget] = useState<EligibleItem | null>(null);
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Edit Review state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editRating, setEditRating] = useState(5);
  const [editTitle, setEditTitle] = useState('');
  const [editComment, setEditComment] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ReviewRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadMyReviews = useCallback(async () => {
    setError('');
    try {
      const res = await marketplaceApi.getMyReviews();
      setReviews(res.data.data.reviews || []);
      setEligible(res.data.data.eligibleToReview || []);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load your reviews.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMyReviews();
  }, [loadMyReviews]);

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!writeTarget) return;
    if (comment.trim().length < 5) {
      pushToast('Please write at least 5 characters in your review.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await sellerApi.submitSellerReview({
        sellerId: writeTarget.sellerId,
        listingId: writeTarget.listingId || undefined,
        orderId: writeTarget.orderId || undefined,
        rating,
        title: title.trim() || undefined,
        comment: comment.trim(),
      });
      pushToast(`Review published for ${writeTarget.sellerName}.`);
      setWriteTarget(null);
      setTitle('');
      setComment('');
      setRating(5);
      await loadMyReviews();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not submit review.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (reviewId: string) => {
    if (editComment.trim().length < 5) {
      pushToast('Review comment must be at least 5 characters.', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      await marketplaceApi.updateMyReview(reviewId, {
        rating: editRating,
        title: editTitle.trim(),
        comment: editComment.trim(),
      });
      setEditingId(null);
      pushToast('Review updated.');
      await loadMyReviews();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update review.'), 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await marketplaceApi.deleteMyReview(deleteTarget._id);
      setReviews((prev) => prev.filter((r) => r._id !== deleteTarget._id));
      pushToast('Review deleted.');
      setDeleteTarget(null);
      await loadMyReviews();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not delete review.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="customer-card p-5">
        <h1 className="text-lg font-bold text-slate-900">My Reviews & Ratings</h1>
        <p className="text-xs text-slate-500">
          Review completed purchases and accepted offers, or update your published feedback.
        </p>
      </div>

      {error && <ErrorRetryBanner message={error} onRetry={loadMyReviews} />}

      {eligible.length > 0 && (
        <section className="customer-card space-y-3 p-5">
          <h2 className="text-sm font-bold text-slate-900">Eligible Purchases & Accepted Deals to Review</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {eligible.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                    {item.listingImage ? (
                      <img
                        src={resolveMediaUrl(item.listingImage)}
                        alt={item.listingTitle}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-slate-400">
                        <Package className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-900">{item.listingTitle}</p>
                    <p className="truncate text-[11px] text-slate-500">
                      Seller: {item.sellerName} · {item.source === 'ORDER' ? `#${item.orderNumber}` : 'Accepted Offer'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setWriteTarget(item);
                    setRating(5);
                    setTitle('');
                    setComment('');
                  }}
                  className="customer-btn-primary shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold"
                >
                  Write Review
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="customer-card p-5">
              <SkeletonBlock theme="customer" className="h-24 w-full" />
            </div>
          ))}
        </div>
      ) : reviews.length === 0 ? (
        <EmptyStateCard
          icon={Star}
          title="You have not submitted any reviews yet."
          subtitle="Once an order is delivered or a seller accepts your offer, you can rate your experience here."
          actionLabel="View Orders"
          actionTo="/buyer/orders"
        />
      ) : (
        <div className="space-y-3">
          {reviews.map((rev) => {
            const sellerObj = typeof rev.sellerId === 'object' ? rev.sellerId : null;
            const listingObj = typeof rev.listingId === 'object' ? rev.listingId : null;
            const isEditing = editingId === rev._id;

            return (
              <div key={rev._id} className="customer-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {sellerObj?.name || 'Seller'}
                      </span>
                      {rev.isVerifiedTransaction && <StatusBadge label="Verified Buyer" tone="success" />}
                    </div>
                    {listingObj?._id && (
                      <Link
                        to={`/listings/${listingObj._id}`}
                        className="mt-0.5 inline-block text-xs font-medium text-rose-600 hover:underline"
                      >
                        {listingObj.title}
                      </Link>
                    )}
                  </div>

                  {!isEditing && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(rev._id);
                          setEditRating(rev.rating);
                          setEditTitle(rev.title || '');
                          setEditComment(rev.comment);
                        }}
                        className="customer-btn-secondary rounded-xl p-2"
                        title="Edit review"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(rev)}
                        className="rounded-xl border border-slate-200 p-2 text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                        title="Delete review"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {isEditing ? (
                  <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
                    <StarPicker value={editRating} onChange={setEditRating} />
                    <input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Headline (optional)"
                      className="customer-input w-full rounded-xl px-3 py-2 text-xs"
                    />
                    <textarea
                      rows={3}
                      value={editComment}
                      onChange={(e) => setEditComment(e.target.value)}
                      className="customer-input w-full rounded-xl px-3 py-2 text-xs"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="customer-btn-secondary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
                      >
                        <X className="h-3.5 w-3.5" /> Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => handleSaveEdit(rev._id)}
                        className="customer-btn-primary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                      >
                        <Check className="h-3.5 w-3.5" /> Save Changes
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 space-y-1.5">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star
                          key={n}
                          className={`h-3.5 w-3.5 ${
                            n <= rev.rating ? 'fill-amber-400 text-amber-500' : 'text-slate-200'
                          }`}
                        />
                      ))}
                      <span className="ml-1 text-[11px] text-slate-400">
                        {new Date(rev.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </span>
                    </div>
                    {rev.title && <p className="text-xs font-bold text-slate-900">{rev.title}</p>}
                    <p className="text-xs leading-relaxed text-slate-600">{rev.comment}</p>
                    {rev.sellerResponse && (
                      <div className="mt-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                        <span className="font-bold text-slate-900">Seller response: </span>
                        {rev.sellerResponse}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Write Review Modal */}
      {writeTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form onSubmit={handleSubmitReview} className="customer-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Rate {writeTarget.sellerName}</h3>
                <p className="mt-0.5 text-xs text-slate-500">{writeTarget.listingTitle}</p>
              </div>
              <button type="button" onClick={() => setWriteTarget(null)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Rating</label>
              <StarPicker value={rating} onChange={setRating} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Review Title (optional)</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Smooth transaction & fast delivery"
                className="customer-input w-full rounded-xl px-3.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Your Review</label>
              <textarea
                rows={3}
                required
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share item condition accuracy, packaging, or seller responsiveness..."
                className="customer-input w-full rounded-xl px-3.5 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setWriteTarget(null)}
                className="customer-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="customer-btn-primary rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                {submitting ? 'Publishing...' : 'Publish Review'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Review"
        description="Delete your seller review? The seller rating summary will automatically recalculate."
        confirmLabel="Delete Review"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
