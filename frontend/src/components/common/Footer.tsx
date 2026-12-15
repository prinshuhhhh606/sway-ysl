import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUp,
  Briefcase,
  CheckCircle2,
  Heart,
  Home,
  LayoutGrid,
  Mail,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { marketplaceApi } from '../../api/marketplace.api';
import { getBackendOrigin } from '../../utils/mediaUrl';
import { BrandBagMark } from './Navbar';
import { prefetchRoute } from '../../utils/routeLoaders';

export function Footer() {
  const navigate = useNavigate();
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [footerSearch, setFooterSearch] = useState('');
  const [footerCity, setFooterCity] = useState(
    () => localStorage.getItem('swayysl_pref_city') || 'Indore'
  );
  const [email, setEmail] = useState('');
  const [submittingSub, setSubmittingSub] = useState(false);
  const [subFeedback, setSubFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    marketplaceApi
      .getPublicSettings()
      .then((res) => setSettings(res.data.data.settings || {}))
      .catch(() => {});
  }, []);

  const tagline =
    (settings.footerTagline as string) ||
    'Buy, sell and discover amazing deals near you. Join our growing verified marketplace community today!';
  const siteName = (settings.siteName as string) || 'SWAYYSL';

  const handleFooterSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (footerSearch.trim()) params.set('q', footerSearch.trim());
    if (footerCity.trim()) params.set('city', footerCity.trim());
    navigate(`/?${params.toString()}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmittingSub(true);
    setSubFeedback(null);
    try {
      const res = await marketplaceApi.subscribeNewsletter(email.trim());
      setSubFeedback({
        ok: true,
        msg: res.data.message || 'Subscribed to SWAYYSL deals & updates!',
      });
      if (!res.data.data?.alreadySubscribed) {
        setEmail('');
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Please enter a valid email address.';
      setSubFeedback({ ok: false, msg });
    } finally {
      setSubmittingSub(false);
    }
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="cv-auto relative overflow-hidden border-t border-[var(--color-border)] bg-[linear-gradient(160deg,color-mix(in_srgb,var(--color-hero-from)_96%,transparent)_0%,color-mix(in_srgb,var(--color-hero-via)_95%,transparent)_52%,color-mix(in_srgb,var(--color-bg)_98%,transparent)_100%)] text-[var(--color-text)] transition-colors duration-200">
      {/* Lightweight Poster Backdrop (avoids buffering 7MB+ video on every page) */}
      <img
        src="/images/hero-bg-poster.jpg"
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-15"
      />

      <div className="relative z-10 mx-auto max-w-7xl px-4 pt-10 pb-8 sm:px-6 lg:pt-14">
        {/* Top Editorial Showcase Header (Matching Image 1 UI) */}
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-4 py-1 text-[11px] font-semibold tracking-wider text-[var(--color-text-muted)] shadow-xs">
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            <span>Discover • Curate • Find Yours</span>
          </div>
        </div>

        <div className="mt-6 grid items-center gap-8 lg:grid-cols-12">
          {/* Left Editorial Statement */}
          <div className="animate-fade-up text-center lg:col-span-3 lg:text-left">
            <h2 className="font-serif-display text-2xl font-bold tracking-tight text-[var(--color-text)] sm:text-3xl">
              Buy • Sell • Connect
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--color-text-muted)] sm:text-sm">
              Your Trusted Marketplace for Everything Second-Hand &amp; New!
            </p>
            <p className="mt-3 inline-block border-b-2 border-emerald-600/60 pb-0.5 font-serif-display text-base font-bold italic text-[var(--color-text)]">
              Smart Choices. Better Deals.
            </p>
          </div>

          {/* Center Brand Logo, Trust Badges, CTAs & Integrated Search Bar */}
          <div className="flex flex-col items-center text-center lg:col-span-6">
            <div className="flex items-center justify-center gap-3">
              <div className="animate-float-slow">
                <BrandBagMark accent="emerald" />
              </div>
              <span className="font-serif-display text-4xl font-extrabold tracking-[0.06em] text-[var(--color-text)] sm:text-5xl lg:text-6xl">
                {siteName}
              </span>
            </div>
            <p className="mt-1 text-xs font-semibold tracking-widest text-[var(--color-text-muted)]">
              Curated Local Marketplace
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-3 py-1 text-[11px] font-semibold shadow-xs">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Verified Sellers
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-3 py-1 text-[11px] font-semibold shadow-xs">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Safe &amp; Secure
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-3 py-1 text-[11px] font-semibold shadow-xs">
                <Zap className="h-3.5 w-3.5 text-amber-500" /> Best Deals
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/?sort=featured"
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-emerald-600 to-teal-700 px-5 py-2.5 text-xs font-bold text-white shadow-md transition hover:-translate-y-0.5 hover:brightness-105"
              >
                <span>Explore Deals</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                to="/#shop-categories"
                className="btn-soft inline-flex items-center gap-1.5 rounded-full bg-[var(--color-surface)]/90 px-5 py-2.5 text-xs font-bold transition hover:-translate-y-0.5"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                <span>View All Categories</span>
              </Link>
            </div>

            {/* Real Working Integrated Footer Search Bar */}
            <form
              onSubmit={handleFooterSearch}
              className="mt-5 flex w-full max-w-xl items-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/98 p-1.5 pl-4 shadow-md focus-within:border-[var(--color-primary)]"
            >
              <Search className="mr-2 h-4 w-4 shrink-0 text-[var(--color-text-subtle)]" />
              <input
                type="text"
                value={footerSearch}
                onChange={(e) => setFooterSearch(e.target.value)}
                aria-label="Footer quick search"
                placeholder="Search for mobiles, cars, furniture..."
                className="min-w-0 flex-1 bg-transparent text-xs text-[var(--color-text)] outline-none placeholder:text-[var(--color-text-subtle)] sm:text-sm"
              />
              <label className="hidden items-center gap-1 border-l border-[var(--color-border)] px-3 text-xs text-[var(--color-text-muted)] sm:flex">
                <MapPin className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                <input
                  type="text"
                  value={footerCity}
                  onChange={(e) => setFooterCity(e.target.value)}
                  aria-label="City"
                  placeholder="City"
                  className="w-20 bg-transparent text-xs font-semibold text-[var(--color-text)] outline-none"
                />
              </label>
              <button
                type="submit"
                aria-label="Search from footer"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-emerald-600 to-teal-700 text-white shadow-sm transition hover:brightness-110"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>

          {/* Right Animated 3D Deals Cart Showcase */}
          <div className="flex justify-center lg:col-span-3 lg:justify-end">
            <Link
              to="/?maxPrice=20000&sort=popular"
              title="Browse top budget deals up to 70% off"
              className="group relative block w-44 overflow-hidden rounded-3xl border border-[var(--color-border)] bg-[#ffe6f1] shadow-lg transition hover:-translate-y-1 sm:w-48"
            >
              <img
                src="/images/footer-cart-3d.jpg"
                alt="SWAYYSL featured deals cart with smartphone, headphones, and Up to 70% OFF tag"
                className="animate-float-slow h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
            </Link>
          </div>
        </div>

        {/* Rounded Main White/Surface 5-Column Directory Card */}
        <div className="mt-10 rounded-[1.75rem] border border-[var(--color-border)] bg-[var(--color-surface)]/98 p-6 shadow-[0_18px_45px_-18px_rgba(233,30,99,0.22)] sm:p-8">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-12">
            {/* Brand Bio Column */}
            <div className="space-y-3 lg:col-span-3">
              <div className="flex items-center gap-2.5">
                <BrandBagMark accent="emerald" />
                <div>
                  <span className="font-serif-display block text-lg font-extrabold tracking-wide text-[var(--color-text)]">
                    {siteName}
                  </span>
                  <span className="text-[11px] font-medium text-[var(--color-text-muted)]">
                    Curated Local Marketplace
                  </span>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-[var(--color-text-muted)]">{tagline}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  to="/buyer"
                  title="Customer Hub"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-pink-100 text-[#e91e63] transition hover:scale-105"
                >
                  <Heart className="h-3.5 w-3.5" />
                </Link>
                <Link
                  to="/voice-assistant"
                  title="AI Voice Assistant"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 transition hover:scale-105"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                </Link>
                <Link
                  to="/safety"
                  title="Trust & Safety"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-white transition hover:scale-105"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {/* Marketplace Links */}
            <div className="lg:col-span-2">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--color-text)]">
                <Home className="h-4 w-4 text-[var(--color-primary)]" /> Marketplace
              </h3>
              <ul className="mt-3 space-y-2 text-xs text-[var(--color-text-muted)]">
                <li><Link to="/" className="transition hover:text-[var(--color-primary)]">Browse All Listings</Link></li>
                <li><Link to="/compare" className="transition hover:text-[var(--color-primary)]">Compare Products</Link></li>
                <li><Link to="/saved-searches" className="transition hover:text-[var(--color-primary)]">Saved Searches</Link></li>
                <li><Link to="/#shop-categories" className="transition hover:text-[var(--color-primary)]">All Categories</Link></li>
                <li><Link to="/?sort=popular" className="transition hover:text-[var(--color-primary)]">Nearby Deals</Link></li>
              </ul>
            </div>

            {/* Workspace Links */}
            <div className="lg:col-span-2">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--color-text)]">
                <Briefcase className="h-4 w-4 text-[var(--color-primary)]" /> Workspace
              </h3>
              <ul className="mt-3 space-y-2 text-xs text-[var(--color-text-muted)]">
                <li><Link to="/buyer" onMouseEnter={() => prefetchRoute('/buyer')} className="transition hover:text-[var(--color-primary)]">Customer Panel</Link></li>
                <li><Link to="/buyer/delivery" onMouseEnter={() => prefetchRoute('/buyer/delivery')} className="transition hover:text-[var(--color-primary)]">Book Delivery Vehicle</Link></li>
                <li><Link to="/become-seller" onMouseEnter={() => prefetchRoute('/become-seller')} className="transition hover:text-[var(--color-primary)]">Seller Panel</Link></li>
                <li><Link to="/seller/register" onMouseEnter={() => prefetchRoute('/seller/register')} className="transition hover:text-[var(--color-primary)]">Seller Register</Link></li>
                <li><Link to="/rider/login" onMouseEnter={() => prefetchRoute('/rider/login')} className="transition hover:text-[var(--color-primary)]">Delivery Partner Login</Link></li>
                <li><Link to="/rider/register" onMouseEnter={() => prefetchRoute('/rider/register')} className="transition hover:text-[var(--color-primary)]">Delivery Partner Register</Link></li>
                <li><Link to="/admin" onMouseEnter={() => prefetchRoute('/admin')} className="transition hover:text-[var(--color-primary)]">Admin Panel</Link></li>
                <li><Link to="/super-admin" onMouseEnter={() => prefetchRoute('/super-admin')} className="transition hover:text-[var(--color-primary)]">Super Admin Panel</Link></li>
                <li><Link to="/login" onMouseEnter={() => prefetchRoute('/login')} className="transition hover:text-[var(--color-primary)]">Sign In / Register</Link></li>
              </ul>
            </div>

            {/* Trust & Guides Links */}
            <div className="lg:col-span-2">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--color-text)]">
                <ShieldCheck className="h-4 w-4 text-emerald-600" /> Trust &amp; Guides
              </h3>
              <ul className="mt-3 space-y-2 text-xs text-[var(--color-text-muted)]">
                <li><Link to="/safety" className="transition hover:text-[var(--color-primary)]">Trust &amp; Safety Center</Link></li>
                <li><Link to="/help" className="transition hover:text-[var(--color-primary)]">Help Center &amp; FAQs</Link></li>
                <li><Link to="/help?slug=buying-guide" className="transition hover:text-[var(--color-primary)]">Smart Buying Guide</Link></li>
                <li><Link to="/help?slug=privacy-policy" className="transition hover:text-[var(--color-primary)]">Privacy &amp; Terms</Link></li>
                <li><Link to="/help?slug=refund-policy" className="transition hover:text-[var(--color-primary)]">Cancellation &amp; Refunds</Link></li>
              </ul>
            </div>

            {/* Stay Updated Real Newsletter Subscription Card */}
            <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/70 p-4 lg:col-span-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff4d8d] to-[#e91e63] text-white shadow-xs">
                  <Mail className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-[var(--color-text)]">Stay Updated</h3>
                  <p className="text-[11px] text-[var(--color-text-muted)]">
                    Get the latest deals &amp; updates
                  </p>
                </div>
              </div>

              <form onSubmit={handleSubscribe} className="mt-3.5 flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] p-1 pl-3">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-label="Subscribe email"
                  placeholder="Enter your email"
                  className="min-w-0 flex-1 bg-transparent text-xs text-[var(--color-text)] outline-none placeholder:text-[var(--color-text-subtle)]"
                />
                <button
                  type="submit"
                  disabled={submittingSub}
                  className="shrink-0 rounded-full bg-gradient-to-r from-[#ff4d8d] to-[#e91e63] px-3.5 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:brightness-105 disabled:opacity-60"
                >
                  {submittingSub ? 'Saving...' : 'Subscribe'}
                </button>
              </form>

              {subFeedback && (
                <p
                  className={`mt-2 text-[11px] font-semibold ${
                    subFeedback.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-[var(--color-danger-text)]'
                  }`}
                >
                  {subFeedback.msg}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Copyright + Made in India + Back to Top */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--color-text-muted)]">
          <p>© {new Date().getFullYear()} {siteName}. All rights reserved.</p>
          <p className="inline-flex items-center gap-1.5 font-medium">
            <span>Made with</span>
            <Heart className="h-3.5 w-3.5 fill-[#e91e63] text-[#e91e63]" />
            <span>in India · {(settings.contactEmail as string) || 'support@swayysl.in'}</span>
          </p>
          <div className="flex items-center gap-3">
            <Link to="/help" className="hover:text-[var(--color-primary)]">About &amp; Help</Link>
            <span aria-hidden="true">|</span>
            <Link to="/safety" className="hover:text-[var(--color-primary)]">Safety</Link>
            <span aria-hidden="true">|</span>
            <a href={`${getBackendOrigin()}/api/public/sitemap.xml`} target="_blank" rel="noreferrer" className="hover:text-[var(--color-primary)]">
              Sitemap
            </a>
            <button
              type="button"
              onClick={scrollToTop}
              aria-label="Scroll back to top"
              title="Back to top"
              className="ml-1 flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#ff4d8d] to-[#e91e63] text-white shadow-md transition hover:-translate-y-0.5"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
