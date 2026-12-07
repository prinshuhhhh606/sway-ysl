import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Flag, MessageCircle, Star } from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { CardListSkeleton } from '../../components/common/SkeletonLoader';
import type { SellerReviewItem } from '../../types/seller.types';

export function SellerReviewsPage() {
  const [reviews, setReviews] = useState<SellerReviewItem[]>([]);
  const [summary, setSummary] = useState<{
    averageRating: number;
    totalReviews: number;
    verifiedReviews: number;
    distribution: Record<number, number>;
  }>({ averageRating: 0, totalReviews: 0, verifiedReviews: 0, distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } });
  const [loading, setLoading] = useState(true);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');

  const loadReviews = useCallback(async () => {
    setLoading(true);
    try {
      const res = await sellerApi.getMySellerReviews();
      setReviews(res.data.data.reviews || []);
      setSummary(res.data.data.summary);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  const handleRespond = async (reviewId: string) => {
    const text = (replyDrafts[reviewId] || '').trim();
    if (!text) return;
    await sellerApi.respondToReview(reviewId, text);
    setFeedback('Response published.');
    await loadReviews();
  };

  const handleReport = async (reviewId: string) => {
    await sellerApi.reportReview(reviewId, 'Inappropriate or abusive content reported by seller');
    setFeedback('Review flagged for admin moderation.');
    await loadReviews();
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Ratings &amp; Verified Reviews</h2>
        <p className="text-sm text-slate-500">
          Respond to verified transaction feedback and monitor store trust rating.
        </p>
      </div>

      {feedback && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-xs font-semibold text-orange-800">
          {feedback}
        </div>
      )}

      {/* Rating Breakdown Card */}
      <div className="seller-card grid gap-6 p-6 md:grid-cols-12">
        <div className="flex flex-col items-center justify-center rounded-2xl bg-orange-50 p-6 text-center md:col-span-4">
          <p className="text-4xl font-extrabold text-orange-600">
            {summary.averageRating ? summary.averageRating.toFixed(1) : '0.0'}
          </p>
          <div className="mt-1 flex items-center gap-1 text-amber-500">
            <Star className="h-4 w-4 fill-current" />
            <span className="text-xs font-bold text-gray-800">
              {summary.totalReviews} reviews ({summary.verifiedReviews} verified)
            </span>
          </div>
        </div>

        <div className="space-y-2 md:col-span-8">
          {[5, 4, 3, 2, 1].map((star) => {
            const count = summary.distribution[star] || 0;
            const pct = summary.totalReviews > 0 ? Math.round((count / summary.totalReviews) * 100) : 0;
            return (
              <div key={star} className="flex items-center gap-3 text-xs">
                <span className="w-8 font-bold text-gray-800">{star} ★</span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-orange-500" style={{ width: `${pct}%` }} />
                </div>
                <span className="w-10 text-right text-slate-500">{count}</span>
              </div>
            );
          })}
        </div>
      </div>

      {loading ? (
        <CardListSkeleton rows={4} theme="seller" />
      ) : reviews.length === 0 ? (
        <div className="seller-card p-10 text-center text-sm text-slate-500">
          No buyer reviews received yet. Only buyers with verified orders or accepted offers can leave a review.
        </div>
      ) : (
        <div className="space-y-4">
          {reviews.map((rev) => (
            <div key={rev._id} className="seller-card space-y-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-gray-900">
                      {rev.buyerId?.name || 'Verified Buyer'}
                    </span>
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-700">
                      {rev.rating} ★
                    </span>
                    {rev.isVerifiedTransaction && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" /> Verified Purchase
                      </span>
                    )}
                    {rev.moderationStatus === 'FLAGGED' && (
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                        Flagged
                      </span>
                    )}
                  </div>
                  {rev.listingId && (
                    <p className="mt-0.5 text-xs text-slate-500">Product: {rev.listingId.title}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleReport(rev._id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:text-red-600"
                >
                  <Flag className="h-3.5 w-3.5" /> Report
                </button>
              </div>

              {rev.title && <p className="text-sm font-semibold text-gray-900">{rev.title}</p>}
              <p className="text-sm text-slate-600">{rev.comment}</p>

              {rev.sellerResponse ? (
                <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                  <strong>Your Response:</strong> {rev.sellerResponse}
                </div>
              ) : (
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={replyDrafts[rev._id] || ''}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [rev._id]: e.target.value }))
                    }
                    placeholder="Write a polite public response to this buyer..."
                    className="seller-input flex-1 rounded-xl px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleRespond(rev._id)}
                    className="seller-btn-primary inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-bold"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> Reply
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
