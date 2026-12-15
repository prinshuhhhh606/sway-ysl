import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Rocket, Sparkles } from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { openRazorpayCheckout } from '../../utils/razorpayCheckout';
import type { ListingItem, PromotionItem, PromotionPlanItem } from '../../types/seller.types';

export function PromoteListingsPage() {
  const [searchParams] = useSearchParams();
  const [plans, setPlans] = useState<PromotionPlanItem[]>([]);
  const [listings, setListings] = useState<ListingItem[]>([]);
  const [promotions, setPromotions] = useState<PromotionItem[]>([]);
  const [selectedListingId, setSelectedListingId] = useState(searchParams.get('listing') || '');
  const [processingKey, setProcessingKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [planRes, listRes, promoRes] = await Promise.all([
        sellerApi.getPromotionPlans(),
        sellerApi.getMyListings({ status: 'ACTIVE' }),
        sellerApi.getSellerPromotions(),
      ]);
      setPlans(planRes.data.data.plans || []);
      const activeItems = listRes.data.data.items || [];
      setListings(activeItems);
      setSelectedListingId((prev) => prev || activeItems[0]?._id || '');
      setPromotions(promoRes.data.data.promotions || []);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not load promotion plans or listings.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handlePromote = async (plan: PromotionPlanItem) => {
    if (!selectedListingId) {
      setError('Select an active listing to promote first.');
      return;
    }
    setError('');
    setFeedback('');
    setProcessingKey(plan.key);

    try {
      const checkoutRes = await sellerApi.checkoutPromotion({
        listingId: selectedListingId,
        planKey: plan.key,
      });
      const { promotion, checkout } = checkoutRes.data.data;

      if (checkout.mode === 'RAZORPAY' && checkout.razorpayKeyId && checkout.providerOrderId) {
        await new Promise<void>((resolve, reject) => {
          openRazorpayCheckout({
            keyId: checkout.razorpayKeyId!,
            orderId: checkout.providerOrderId,
            amountInRupees: checkout.amount || plan.price,
            description: `${plan.title} — ${plan.durationDays} days boost`,
            onSuccess: async (resp) => {
              try {
                await sellerApi.verifyPromotion({
                  promotionId: promotion._id,
                  razorpayOrderId: resp.razorpay_order_id,
                  razorpayPaymentId: resp.razorpay_payment_id,
                  razorpaySignature: resp.razorpay_signature,
                });
                resolve();
              } catch (verifyErr) {
                reject(verifyErr);
              }
            },
            onFailure: (reason) => reject(new Error(reason)),
          }).catch(reject);
        });
      } else {
        // Verify promotion payment via server-signed checkout signature
        await sellerApi.verifyPromotion({
          promotionId: promotion._id,
          checkoutSignature: checkout.checkoutSignature,
        });
      }

      setFeedback(`${plan.title} activated for ${plan.durationDays} days!`);
      await loadData();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } }; message?: string })?.response?.data
          ?.message ||
        (err as { message?: string })?.message ||
        'Promotion checkout failed.';
      setError(msg);
    } finally {
      setProcessingKey('');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Promote &amp; Boost Listings</h2>
        <p className="text-sm text-slate-500">
          Increase visibility with Featured badges, Top of Search priority, Urgent tags &amp; Homepage Spotlight.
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

      {/* Select Listing to Boost */}
      <div className="seller-card p-5">
        <label className="block text-sm font-bold text-gray-900">
          1. Select Active Listing to Boost
        </label>
        <select
          value={selectedListingId}
          onChange={(e) => setSelectedListingId(e.target.value)}
          className="seller-input mt-2 w-full rounded-xl px-4 py-2.5 text-sm sm:max-w-lg"
        >
          {listings.length === 0 ? (
            <option value="">No active listings available — publish &amp; approve an ad first</option>
          ) : (
            listings.map((item) => (
              <option key={item._id} value={item._id}>
                {item.title} — ₹{item.price.toLocaleString('en-IN')}
              </option>
            ))
          )}
        </select>
      </div>

      {/* 5 Promotion Plans */}
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {loading && plans.length === 0 ? (
          <div className="seller-card p-6 text-sm text-slate-500">Loading promotion plans...</div>
        ) : (
          plans.map((plan) => (
          <div key={plan.key} className="seller-card flex flex-col justify-between p-6">
            <div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-3 py-1 text-xs font-bold text-orange-700">
                  <Sparkles className="h-3.5 w-3.5" /> {plan.badgeLabel}
                </span>
                <span className="text-xs font-semibold text-slate-500">{plan.durationDays} Days</span>
              </div>

              <h3 className="mt-3 text-lg font-bold text-gray-900">{plan.title}</h3>
              <p className="mt-1 text-xs text-slate-500">{plan.tagline}</p>

              <p className="mt-4 text-3xl font-extrabold text-gray-900">
                ₹{plan.price.toLocaleString('en-IN')}
              </p>

              <ul className="mt-4 space-y-2 text-xs text-slate-600">
                {plan.benefits.map((b) => (
                  <li key={b} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              disabled={!selectedListingId || processingKey === plan.key}
              onClick={() => handlePromote(plan)}
              className="seller-btn-primary mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold disabled:opacity-50"
            >
              <Rocket className="h-4 w-4" />
              <span>{processingKey === plan.key ? 'Activating...' : `Activate ${plan.title}`}</span>
            </button>
          </div>
          ))
        )}
      </div>

      {/* Promotion Status & History */}
      <div className="seller-card p-6">
        <h3 className="text-base font-bold text-gray-900">Active &amp; Past Promotions</h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                <th className="py-2 pr-4">Listing</th>
                <th className="py-2 pr-4">Plan</th>
                <th className="py-2 pr-4">Price</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Expiry Date</th>
              </tr>
            </thead>
            <tbody>
              {promotions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-xs text-slate-500">
                    No promotions purchased yet.
                  </td>
                </tr>
              ) : (
                promotions.map((p) => (
                  <tr key={p._id} className="border-b border-slate-100">
                    <td className="py-3 pr-4 font-semibold text-gray-900">{p.listingId?.title}</td>
                    <td className="py-3 pr-4 text-slate-700">{p.planTitle}</td>
                    <td className="py-3 pr-4 font-medium">₹{p.price.toLocaleString('en-IN')}</td>
                    <td className="py-3 pr-4">
                      <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-orange-700">
                        {p.status}
                      </span>
                    </td>
                    <td className="py-3 text-xs text-slate-500">
                      {p.expiresAt ? new Date(p.expiresAt).toLocaleDateString('en-IN') : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
