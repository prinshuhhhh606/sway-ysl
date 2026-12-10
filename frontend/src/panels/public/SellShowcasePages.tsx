import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  CircleHelp,
  LogIn,
  MessageSquare,
  Rocket,
  ShieldCheck,
  Sparkles,
  Store,
  Tag,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { marketplaceApi, type CmsPageItem } from '../../api/marketplace.api';
import { useAuth } from '../../context/AuthContext';
import { usePageMeta } from '../../utils/usePageMeta';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import type { PromotionPlanItem } from '../../types/seller.types';

export function SellHubPage() {
  usePageMeta({
    title: 'Seller Hub · Sell on SWAYYSL',
    description: 'Explore selling opportunities, verified storefronts, real-time buyer chat, and price offers on SWAYYSL.',
  });

  const { isAuthenticated } = useAuth();

  const highlights = [
    {
      icon: Store,
      title: 'Dedicated Seller Storefront',
      desc: 'Publish products with rich photos, specifications, and your own shareable /seller store URL.',
    },
    {
      icon: MessageSquare,
      title: 'Real-Time Buyer Chat & Leads',
      desc: 'Respond immediately with quick replies, photo attachments, and structured buyer lead tracking.',
    },
    {
      icon: Tag,
      title: 'Smart Price Offers & Reservations',
      desc: 'Accept, counter, or decline offers cleanly and reserve inventory during active negotiations.',
    },
    {
      icon: Sparkles,
      title: 'AI Listing & Price Advice',
      desc: 'Generate clean product descriptions and check local category benchmarks inside Seller Studio.',
    },
    {
      icon: ShieldCheck,
      title: 'Verified KYC Trust Badge',
      desc: 'Verify your identity once to unlock trusted seller badges across search results and product pages.',
    },
    {
      icon: TrendingUp,
      title: 'Analytics, Coupons & QR Campaigns',
      desc: 'Monitor listing views, conversion funnels, discount coupons, and printable QR flyers.',
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6">
      <section className="market-card overflow-hidden p-6 sm:p-10">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
          <div className="space-y-4 lg:col-span-8">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
              <Store className="h-3.5 w-3.5" /> SWAYYSL Seller Hub
            </span>
            <h1 className="font-serif-display text-3xl font-extrabold tracking-tight text-[var(--color-text)] sm:text-4xl">
              Start selling across your city with trusted local reach.
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-[var(--color-text-muted)]">
              Create your seller account in minutes, activate selling on your existing SWAYYSL profile,
              or sign in to manage ads, buyer enquiries, orders, and payouts from one studio.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                to="/seller/register"
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-emerald-600 to-teal-700 px-6 py-3 text-xs font-extrabold text-white shadow-md transition hover:brightness-105 sm:text-sm"
              >
                <UserPlus className="h-4 w-4" />
                <span>Register as Seller</span>
              </Link>
              <Link
                to={isAuthenticated ? '/seller' : '/seller/login'}
                className="btn-soft inline-flex items-center gap-2 rounded-full px-6 py-3 text-xs font-bold sm:text-sm"
              >
                <LogIn className="h-4 w-4" />
                <span>{isAuthenticated ? 'Open Seller Studio' : 'Seller Login'}</span>
              </Link>
              <Link
                to="/sell/plans"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-[var(--color-primary)] hover:underline"
              >
                <BadgeCheck className="h-4 w-4" /> Benefits &amp; Pricing <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          <div className="flex justify-center lg:col-span-4">
            <img
              src="/images/panel-seller-3d.jpg"
              alt="SWAYYSL Seller Studio"
              className="h-52 w-52 rounded-3xl border border-[var(--color-border)] object-cover shadow-lg"
            />
          </div>
        </div>
      </section>

      <section className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {highlights.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="market-card p-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--color-surface-soft)] text-emerald-700">
                <Icon className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-base font-bold text-[var(--color-text)]">{item.title}</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-text-muted)]">
                {item.desc}
              </p>
            </div>
          );
        })}
      </section>
    </div>
  );
}

export function SellPlansPage() {
  usePageMeta({
    title: 'Seller Benefits & Pricing · SWAYYSL',
    description: 'Explore free SWAYYSL seller onboarding benefits and visibility boost plans.',
  });

  const { isAuthenticated } = useAuth();
  const [plans, setPlans] = useState<PromotionPlanItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    sellerApi
      .getPromotionPlans()
      .then((res) => setPlans(res.data.data.plans || []))
      .catch(() => setPlans([]))
      .finally(() => setLoading(false));
  }, []);

  const includedBenefits = [
    'Free Seller Registration & Storefront Setup',
    'Unified Customer + Seller Account Identity',
    'Direct Real-Time Buyer Chat, Image & Voice Notes',
    'Structured Offer Negotiation & Order Invoicing',
    'Verified KYC Badge & Trust Protection',
    'Optional Boost Plans Only When You Want Extra Visibility',
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <div className="market-card p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
              <BadgeCheck className="h-3.5 w-3.5" /> Transparent Pricing
            </span>
            <h1 className="font-serif-display mt-3 text-3xl font-extrabold text-[var(--color-text)]">
              Seller Benefits &amp; Visibility Plans
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-[var(--color-text-muted)]">
              Starting on SWAYYSL is free. Upgrade individual listings anytime using our optional
              visibility promotion packs.
            </p>
          </div>
          <Link
            to="/seller/register"
            className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-emerald-600 to-teal-700 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm"
          >
            <UserPlus className="h-4 w-4" /> Register as Seller
          </Link>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {includedBenefits.map((benefit) => (
            <div
              key={benefit}
              className="flex items-center gap-2.5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/50 px-4 py-3 text-xs font-semibold text-[var(--color-text)]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{benefit}</span>
            </div>
          ))}
        </div>
      </div>

      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Rocket className="h-5 w-5 text-[var(--color-primary)]" />
          <h2 className="font-serif-display text-2xl font-bold text-[var(--color-text)]">
            Available Listing Promotion Plans
          </h2>
        </div>

        {loading ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="market-card p-6 space-y-3">
                <SkeletonBlock className="h-6 w-32" />
                <SkeletonBlock className="h-8 w-24" />
                <SkeletonBlock className="h-16 w-full" />
              </div>
            ))}
          </div>
        ) : plans.length === 0 ? (
          <div className="market-card p-6 text-sm text-[var(--color-text-muted)]">
            Promotion packs can be viewed directly inside your Seller Studio under{' '}
            <Link to="/seller/promotions" className="font-semibold text-[var(--color-primary)] hover:underline">
              Promote Listings
            </Link>
            .
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((plan) => (
              <div key={plan._id} className="market-card flex flex-col justify-between p-6">
                <div>
                  <span className="inline-block rounded-full bg-[var(--color-surface-soft)] px-3 py-0.5 text-[11px] font-bold text-[var(--color-primary)]">
                    {plan.badgeLabel} · {plan.durationDays} Days
                  </span>
                  <h3 className="mt-3 text-lg font-extrabold text-[var(--color-text)]">{plan.title}</h3>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">{plan.tagline}</p>
                  <p className="mt-4 text-3xl font-extrabold text-[var(--color-text)]">
                    ₹{Number(plan.price || 0).toLocaleString('en-IN')}
                  </p>
                  <ul className="mt-4 space-y-2 text-xs text-[var(--color-text-muted)]">
                    {(plan.benefits || []).map((b) => (
                      <li key={b} className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  to={isAuthenticated ? '/seller/promotions' : '/seller/register'}
                  className="btn-primary mt-6 inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-bold"
                >
                  <span>{isAuthenticated ? 'Boost a Listing' : 'Start Selling Free'}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function SellHelpPage() {
  usePageMeta({
    title: 'Seller Help & Support · SWAYYSL',
    description: 'Get guidance on seller onboarding, KYC verification, ad moderation, and payouts.',
  });

  const { isAuthenticated } = useAuth();
  const [guide, setGuide] = useState<CmsPageItem | null>(null);

  useEffect(() => {
    marketplaceApi
      .getCmsPage('selling-guide')
      .then((res) => setGuide(res.data.data.page))
      .catch(() => setGuide(null));
  }, []);

  const faqs = [
    {
      q: 'How do I register as a seller if I already have a Customer account?',
      a: 'SWAYYSL uses one unified USER account. Sign in with your customer credentials and visit Register as Seller (/seller/register) or Seller Studio (/seller) to activate your seller storefront without creating a duplicate login.',
    },
    {
      q: 'Why does a newly published product show Pending Approval?',
      a: 'Published listings enter moderation review to keep the marketplace safe from prohibited items or spam. Once approved by an Admin, your product goes live automatically across search and discovery feeds.',
    },
    {
      q: 'How do I submit KYC documents and manage payouts?',
      a: 'Open Seller Studio -> Seller Profile to upload KYC documents and configure bank or UPI payout details. Verified sellers receive priority trust badges across listings.',
    },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-10 sm:px-6">
      <div className="market-card p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
              <CircleHelp className="h-6 w-6" />
            </span>
            <div>
              <h1 className="font-serif-display text-2xl font-extrabold text-[var(--color-text)] sm:text-3xl">
                Seller Help &amp; Support
              </h1>
              <p className="mt-1 text-xs text-[var(--color-text-muted)] sm:text-sm">
                Everything you need for smooth seller onboarding, listing approvals, and account management.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              to="/seller/register"
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-emerald-600 to-teal-700 px-4 py-2 text-xs font-bold text-white"
            >
              <UserPlus className="h-3.5 w-3.5" /> Register as Seller
            </Link>
            <Link
              to={isAuthenticated ? '/seller/support' : '/seller/login'}
              className="btn-soft inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {isAuthenticated ? 'Open Support Ticket' : 'Seller Login'}
            </Link>
          </div>
        </div>

        {guide && (
          <div className="mt-6 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/50 p-5">
            <h2 className="text-sm font-bold text-[var(--color-text)]">{guide.title}</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--color-text-muted)] whitespace-pre-line">
              {guide.content}
            </p>
          </div>
        )}
      </div>

      <section className="space-y-3">
        {faqs.map((item) => (
          <div key={item.q} className="market-card p-5">
            <h3 className="text-sm font-bold text-[var(--color-text)]">{item.q}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-text-muted)]">{item.a}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
