import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpDown,
  ArrowUpRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crosshair,
  Crown,
  Filter,
  Flame,
  GitCompare,
  Heart,
  IndianRupee,
  Layers,
  MapPin,
  Megaphone,
  Mic,
  Package,
  Search,
  Shield,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Store,
  Tag,
  Target,
  Users,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { marketplaceApi } from '../../api/marketplace.api';
import { ListingGridSkeleton } from '../../components/common/SkeletonLoader';
import { useAuth } from '../../context/AuthContext';
import { useCompare } from '../../context/CompareContext';
import { ProductCard } from '../../components/public/ProductCard';
import { ViewportVideo } from '../../components/common/ViewportVideo';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { usePageMeta } from '../../utils/usePageMeta';
import { prefetchRoute } from '../../utils/routeLoaders';
import type { ListingItem } from '../../types/seller.types';

const CATEGORIES = [
  {
    name: 'Mobiles',
    backendCategory: 'Mobiles & Tablets',
    tag: 'Phones & Tablets',
    image: '/images/cat-mobiles.jpg',
  },
  {
    name: 'Fashion',
    backendCategory: 'Fashion',
    tag: 'Style & Wear',
    image: '/images/cat-fashion.jpg',
  },
  {
    name: 'Laptops',
    backendCategory: 'Computers & Laptops',
    tag: 'PCs & Gadgets',
    image: '/images/cat-laptops.jpg',
  },
  {
    name: 'Cars',
    backendCategory: 'Vehicles',
    tag: 'Verified Cars',
    image: '/images/cat-cars.jpg',
  },
  {
    name: 'Bikes',
    backendCategory: 'Vehicles',
    tag: 'Two Wheelers',
    image: '/images/cat-bikes.jpg',
  },
  {
    name: 'Furniture',
    backendCategory: 'Furniture',
    tag: 'Home Decor',
    image: '/images/cat-furniture.jpg',
  },
  {
    name: 'Electronics',
    backendCategory: 'Electronics',
    tag: 'Smart Devices',
    image: '/images/cat-electronics.jpg',
    popular: true,
  },
  {
    name: 'Books & Sports',
    backendCategory: 'Books & Hobbies',
    tag: 'Study & Hobby',
    image: '/images/cat-books.jpg',
  },
];

const FILTER_CATEGORY_OPTIONS = [
  'Mobiles & Tablets',
  'Fashion',
  'Computers & Laptops',
  'Vehicles',
  'Furniture',
  'Electronics',
  'Books & Hobbies',
  'Home Appliances',
  'Properties',
  'Sports Equipment',
];

const DEFAULT_CITY_OPTIONS = [
  'Indore',
  'Bhopal',
  'Mumbai',
  'Delhi',
  'Bengaluru',
  'Pune',
  'Hyderabad',
  'Chennai',
  'Jaipur',
  'Ahmedabad',
  'Kolkata',
];

const QUICK_TAGS = [
  { label: 'Mobiles', category: 'Mobiles & Tablets' },
  { label: 'Fashion', category: 'Fashion' },
  { label: 'Laptops', category: 'Computers & Laptops' },
  { label: 'Cars', category: 'Vehicles' },
  { label: 'Furniture', category: 'Furniture' },
  { label: 'Electronics', category: 'Electronics' },
];

const VOICE_EXAMPLES = [
  {
    id: 'hinglish-buy',
    lang: 'Hinglish',
    query: '“Indore mein 15,000 rupaye ke andar second-hand iPhone dikhao.”',
    intent: 'SEARCH_PRODUCT',
    entities: [
      { label: 'Category', value: 'Mobiles (Apple)' },
      { label: 'Max Budget', value: '₹15,000' },
      { label: 'City', value: 'Indore' },
      { label: 'Condition', value: 'Used' },
    ],
    reply: 'Indore mein ₹15,000 ke andar active iPhone listings dikha rahi hoon.',
  },
  {
    id: 'hindi-sell',
    lang: 'Hindi / Hinglish',
    query: '“Mujhe Dell Inspiron laptop sell karna hai, 8GB RAM aur 512GB SSD hai.”',
    intent: 'CREATE_LISTING',
    entities: [
      { label: 'Brand & Model', value: 'Dell Inspiron' },
      { label: 'Specs', value: '8GB RAM · 512GB SSD' },
      { label: 'Next Step', value: 'Ask Price & Condition' },
      { label: 'Safety', value: 'Preview Before Publish' },
    ],
    reply: 'Great! Expected price aur purchase year bataiye, main title & description draft kar dungi.',
  },
  {
    id: 'english-neg',
    lang: 'English',
    query: '“Ask the seller if they can accept ₹18,000 for this laptop.”',
    intent: 'DRAFT_NEGOTIATION_MESSAGE',
    entities: [
      { label: 'Offer Price', value: '₹18,000' },
      { label: 'Tone', value: 'Polite & Direct' },
      { label: 'Approval', value: 'Requires Buyer Confirm' },
      { label: 'Channel', value: 'Real-Time Chat' },
    ],
    reply: 'Draft ready: “Hi! Would you consider ₹18,000 for this laptop if I pick it up this week?”',
  },
];

const CURATED_BANNERS = [
  {
    title: 'Tech & Gadgets',
    desc: 'Verified phones, laptops & audio gear.',
    image: '/images/cat-electronics.jpg',
    to: '/?category=Electronics#listings-results',
  },
  {
    title: 'Fashion & Style',
    desc: 'Curated outfits, bags & accessories.',
    image: '/images/cat-fashion.jpg',
    to: '/?category=Fashion#listings-results',
  },
  {
    title: 'Aesthetic Home',
    desc: 'Modern furniture & cozy decor pieces.',
    image: '/images/cat-furniture.jpg',
    to: '/?category=Furniture#listings-results',
  },
];

const WAVE_BARS = [35, 65, 90, 50, 100, 70, 45, 85, 95, 55, 75, 40, 80, 50];

interface SelectedWorkItem {
  id: string;
  caption: string;
  aspect: 'tall' | 'compact';
  to: string;
  image: string;
  video: string;
  fallbackVideo: string;
}

const SELECTED_WORK_LEFT: SelectedWorkItem[] = [
  {
    id: 'work-strategy-motion',
    caption: 'Without strategy, even beautiful design is just noise — classic Pontiac motion study',
    aspect: 'tall',
    to: '/?category=Vehicles#listings-results',
    image: '/images/selected-work-1-poster.jpg',
    video: '/videos/selected-work-1.mp4',
    fallbackVideo: 'https://v1.pinimg.com/videos/iht/expMp4/31/f6/48/31f648ea8e69c61c71c7891aaa382fc8_720w.mp4',
  },
  {
    id: 'work-living-objects',
    caption: 'Sculptural home accents and textured lounge pieces crafted for modern spaces',
    aspect: 'compact',
    to: '/?category=Furniture#listings-results',
    image: '/images/selected-work-3-poster.jpg',
    video: '/videos/selected-work-3.mp4',
    fallbackVideo: 'https://v1.pinimg.com/videos/iht/expMp4/e4/1e/08/e41e0861d9ac6d2c8f939935e199bbcb_720w.mp4',
  },
  {
    id: 'work-boutique-collection',
    caption: 'New in store — cozy tailored layers, plaid textures and curated boutique looks',
    aspect: 'compact',
    to: '/?category=Fashion#listings-results',
    image: '/images/selected-work-5-poster.jpg',
    video: '/videos/selected-work-5.mp4',
    fallbackVideo: 'https://v1.pinimg.com/videos/iht/expMp4/30/54/a6/3054a61b96103ffa52ee09f2aa09072c_720w.mp4',
  },
];

const SELECTED_WORK_RIGHT: SelectedWorkItem[] = [
  {
    id: 'work-fashion-archive',
    caption: 'Interactive 3D fashion & sneaker showcase — shop curated street style effortlessly',
    aspect: 'tall',
    to: '/?category=Fashion#listings-results',
    image: '/images/selected-work-2-poster.jpg',
    video: '/videos/selected-work-2.mp4',
    fallbackVideo: 'https://v1.pinimg.com/videos/iht/expMp4/28/52/db/2852dbfb5898179374986022459a0258_720w.mp4',
  },
  {
    id: 'work-architectural-living',
    caption: 'Modern residential spaces & architectural living inspirations curated near you',
    aspect: 'tall',
    to: '/?category=Furniture#listings-results',
    image: '/images/selected-work-4-poster.jpg',
    video: '/videos/selected-work-4.mp4',
    fallbackVideo: 'https://v1.pinimg.com/videos/iht/expMp4/73/b8/d3/73b8d36352e202cd794c911a3634fd04_720w.mp4',
  },
];

function SelectedWorkCard({ item }: { item: SelectedWorkItem }) {
  const aspectClass =
    item.aspect === 'tall'
      ? 'aspect-[365/460] md:aspect-[500/675]'
      : 'aspect-square';

  return (
    <Link to={item.to} className="group block text-left">
      <div
        className={`relative overflow-hidden rounded-[1.75rem] bg-[#4d0a27] ring-1 ring-[#f5a3c7]/20 transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[0.98] md:rounded-[2rem] ${aspectClass}`}
      >
        <ViewportVideo
          poster={item.image}
          className="h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-105"
          sources={[
            { src: item.video, type: 'video/mp4' },
            { src: item.fallbackVideo, type: 'video/mp4' },
          ]}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-4 right-4 flex h-10 w-10 scale-90 items-center justify-center rounded-full bg-white text-[#6e0f38] opacity-0 shadow-md transition-all duration-300 group-hover:scale-100 group-hover:opacity-100"
        >
          <ArrowUpRight className="h-4 w-4" />
        </span>
      </div>
      <p className="mt-4 max-w-[92%] text-base font-normal leading-snug text-white/90 transition-colors duration-300 group-hover:text-white sm:mt-6 sm:text-xl">
        {item.caption}
      </p>
    </Link>
  );
}

export function HomePage() {
  usePageMeta({
    title: 'SWAYYSL · Curated Local Marketplace',
    description:
      'Buy and sell verified second-hand & new items near you with price comparison, saved search alerts, and real-time chat.',
  });

  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (location.hash) {
      const targetId = location.hash.slice(1);
      window.setTimeout(() => {
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    }
  }, [location.hash, location.search]);
  const { isAuthenticated } = useAuth();
  const { compareIds, clearCompare } = useCompare();

  const [activeVoiceIdx, setActiveVoiceIdx] = useState(0);
  const [aiCategory, setAiCategory] = useState(searchParams.get('category') || 'Mobiles & Tablets');
  const [aiMaxBudget, setAiMaxBudget] = useState(searchParams.get('maxPrice') || '15000');
  const [aiCity, setAiCity] = useState(
    searchParams.get('city') || localStorage.getItem('swayysl_pref_city') || 'Indore'
  );
  const [aiCondition, setAiCondition] = useState('Good');
  const [publicListings, setPublicListings] = useState<Array<ListingItem & { distanceKm?: number }>>([]);
  const [loadingListings, setLoadingListings] = useState(true);
  const [listingsError, setListingsError] = useState('');
  const [loadingDiscovery, setLoadingDiscovery] = useState(true);
  const [discoveryError, setDiscoveryError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [discovery, setDiscovery] = useState<{
    engine: string;
    trending: ListingItem[];
    newlyAdded: ListingItem[];
    budgetFriendly: ListingItem[];
    featured: ListingItem[];
    nearby: Array<ListingItem & { distanceKm?: number }>;
    recentlyViewed: ListingItem[];
    recommendedForYou: ListingItem[];
  }>({
    engine: 'rule_based_popular_fallback',
    trending: [],
    newlyAdded: [],
    budgetFriendly: [],
    featured: [],
    nearby: [],
    recentlyViewed: [],
    recommendedForYou: [],
  });
  const [discoverTab, setDiscoverTab] = useState<
    'recommended' | 'trending' | 'newlyAdded' | 'budgetFriendly' | 'nearby'
  >('recommended');

  // Exclude items already shown in Matching Local Listings so cards are never duplicated
  const matchingListingIds = useMemo(
    () => new Set(publicListings.map((item) => String(item._id))),
    [publicListings]
  );

  const deduplicatedDiscovery = useMemo(() => {
    const excludeMatching = <T extends ListingItem>(items: T[]): T[] => {
      const seen = new Set<string>();
      return items.filter((item) => {
        const id = String(item._id);
        if (!id || matchingListingIds.has(id) || seen.has(id)) {
          return false;
        }
        seen.add(id);
        return true;
      });
    };

    return {
      recommendedForYou: excludeMatching(discovery.recommendedForYou),
      trending: excludeMatching(discovery.trending),
      newlyAdded: excludeMatching(discovery.newlyAdded),
      budgetFriendly: excludeMatching(discovery.budgetFriendly),
      nearby: excludeMatching(discovery.nearby),
      recentlyViewed: excludeMatching(discovery.recentlyViewed),
    };
  }, [discovery, matchingListingIds]);

  const activeDiscoveryItems = useMemo(() => {
    switch (discoverTab) {
      case 'recommended':
        return deduplicatedDiscovery.recommendedForYou;
      case 'trending':
        return deduplicatedDiscovery.trending;
      case 'newlyAdded':
        return deduplicatedDiscovery.newlyAdded;
      case 'budgetFriendly':
        return deduplicatedDiscovery.budgetFriendly;
      case 'nearby':
      default:
        return deduplicatedDiscovery.nearby;
    }
  }, [discoverTab, deduplicatedDiscovery]);

  const hasAnyDiscoverySource =
    discovery.recommendedForYou.length > 0 ||
    discovery.trending.length > 0 ||
    discovery.newlyAdded.length > 0 ||
    discovery.budgetFriendly.length > 0 ||
    discovery.nearby.length > 0 ||
    discovery.recentlyViewed.length > 0;
  const [quickViewItem, setQuickViewItem] = useState<ListingItem | null>(null);
  const [savedNotice, setSavedNotice] = useState('');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [selectedCatCard, setSelectedCatCard] = useState<string>('');
  const categoryTrackRef = useRef<HTMLDivElement | null>(null);

  const [condition, setCondition] = useState(searchParams.get('condition') || 'ALL');
  const [sort, setSort] = useState(searchParams.get('sort') || 'featured');
  const [minPrice, setMinPrice] = useState(searchParams.get('minPrice') || '');
  const [maxPrice, setMaxPrice] = useState(searchParams.get('maxPrice') || '');
  const [includeSold, setIncludeSold] = useState(false);

  // Keep sort / maxPrice / minPrice / condition synchronized whenever Navbar links update URL params
  useEffect(() => {
    setSort(searchParams.get('sort') || 'featured');
    setMaxPrice(searchParams.get('maxPrice') || '');
    setMinPrice(searchParams.get('minPrice') || '');
    setCondition(searchParams.get('condition') || 'ALL');
    const urlCat = searchParams.get('category') || '';
    if (!urlCat) setSelectedCatCard('');
  }, [searchParams]);

  const updateSearchParam = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, val] of Object.entries(updates)) {
      if (val && val.trim()) next.set(key, val.trim());
      else next.delete(key);
    }
    setSearchParams(next);
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setSavedNotice('Browser geolocation is unavailable. Select a city from the filter bar.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        updateSearchParam({
          lat: pos.coords.latitude.toFixed(5),
          lng: pos.coords.longitude.toFixed(5),
          radiusKm: searchParams.get('radiusKm') || '10',
        });
        setSavedNotice(`Filtering listings near your GPS location (within ${searchParams.get('radiusKm') || '10'} km).`);
      },
      () => {
        setSavedNotice('Location permission denied. Choose your city directly from the dropdown.');
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleCategoryCardSelect = (cat: (typeof CATEGORIES)[number]) => {
    setSelectedCatCard(cat.name);
    updateSearchParam({
      category: cat.backendCategory,
      q: null,
    });
    document.getElementById('listings-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const activeVoice = VOICE_EXAMPLES[activeVoiceIdx];
  const queryTerm = searchParams.get('q') || '';
  const categoryFilter = searchParams.get('category') || '';
  const cityFilter = searchParams.get('city') || '';
  const pincodeFilter = searchParams.get('pincode') || '';
  const latFilter = searchParams.get('lat') || '';
  const lngFilter = searchParams.get('lng') || '';
  const radiusFilter = searchParams.get('radiusKm') || '';

  useEffect(() => {
    let active = true;
    setLoadingListings(true);
    setListingsError('');
    marketplaceApi
      .searchPublicListings({
        q: queryTerm || undefined,
        category: categoryFilter || undefined,
        city: cityFilter || undefined,
        pincode: pincodeFilter || undefined,
        lat: latFilter || undefined,
        lng: lngFilter || undefined,
        radiusKm: radiusFilter || undefined,
        condition: condition !== 'ALL' ? condition : undefined,
        minPrice: minPrice || undefined,
        maxPrice: maxPrice || undefined,
        includeSold: includeSold ? 'true' : undefined,
        sort,
        limit: 12,
      })
      .then((listRes) => {
        if (!active) return;
        setPublicListings(listRes.data.data.items || []);
      })
      .catch(() => {
        if (!active) return;
        setPublicListings([]);
        setListingsError('Unable to load marketplace listings. Check that the backend server is running on port 5000 and retry.');
      })
      .finally(() => {
        if (active) setLoadingListings(false);
      });
    return () => {
      active = false;
    };
  }, [queryTerm, categoryFilter, cityFilter, pincodeFilter, latFilter, lngFilter, radiusFilter, condition, minPrice, maxPrice, includeSold, sort, reloadTick]);

  useEffect(() => {
    let active = true;
    setLoadingDiscovery(true);
    setDiscoveryError('');
    marketplaceApi
      .discover({
        lat: latFilter ? Number(latFilter) : undefined,
        lng: lngFilter ? Number(lngFilter) : undefined,
        radiusKm: radiusFilter ? Number(radiusFilter) : undefined,
        city: cityFilter || undefined,
      })
      .then((discRes) => {
        if (!active) return;
        setDiscovery(discRes.data.data);
      })
      .catch(() => {
        if (!active) return;
        setDiscoveryError('Curated discovery feeds are temporarily unavailable.');
      })
      .finally(() => {
        if (active) setLoadingDiscovery(false);
      });
    return () => {
      active = false;
    };
  }, [cityFilter, latFilter, lngFilter, radiusFilter, reloadTick]);

  const handleSaveCurrentSearch = async () => {
    if (!isAuthenticated) {
      setSavedNotice('Please sign in first to save searches & receive smart alerts.');
      return;
    }
    const label = [categoryFilter || 'All', queryTerm || '', cityFilter || ''].filter(Boolean).join(' · ') || 'My Local Search';
    try {
      await marketplaceApi.createSavedSearch({
        name: label.slice(0, 80),
        query: queryTerm,
        category: categoryFilter || 'ALL',
        city: cityFilter,
        pincode: pincodeFilter,
        condition,
        minPrice: minPrice ? Number(minPrice) : null,
        maxPrice: maxPrice ? Number(maxPrice) : null,
        radiusKm: radiusFilter ? Number(radiusFilter) : null,
        lat: latFilter ? Number(latFilter) : null,
        lng: lngFilter ? Number(lngFilter) : null,
        alertsEnabled: true,
        frequency: 'INSTANT',
      });
      setSavedNotice(`Saved "${label}" — alerts active in Saved Searches.`);
    } catch {
      setSavedNotice('Could not save this search alert right now.');
    }
  };

  const handleApplyStructuredAiSearch = () => {
    const nextParams = new URLSearchParams();
    if (aiCategory && aiCategory !== 'ALL') nextParams.set('category', aiCategory);
    if (aiCity.trim()) nextParams.set('city', aiCity.trim());
    if (aiMaxBudget) {
      nextParams.set('maxPrice', aiMaxBudget);
      setMaxPrice(aiMaxBudget);
    } else {
      setMaxPrice('');
    }
    if (aiCondition && aiCondition !== 'ALL') {
      setCondition(aiCondition);
    } else {
      setCondition('ALL');
    }
    setSearchParams(nextParams);
    document.getElementById('listings-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div>
      {/* Editorial Full-Bleed Video Hero Banner */}
      <section className="relative flex min-h-[520px] items-center overflow-hidden border-b border-[var(--color-border)]/70 transition-colors duration-200 lg:min-h-[600px]">
        <ViewportVideo
          poster="/images/hero-bg-poster.jpg"
          aria-hidden="true"
          className="motion-silk-video absolute inset-0 h-full w-full object-cover object-right md:object-center"
          sources={[
            { src: '/videos/hero-banner-old.mp4', type: 'video/mp4' },
            {
              src: 'https://videos.pexels.com/video-files/7854909/7854909-hd_1920_1080_25fps.mp4',
              type: 'video/mp4',
            },
            {
              src: 'https://videos.pexels.com/video-files/7854909/7854909-uhd_3840_2160_25fps.mp4',
              type: 'video/mp4',
            },
          ]}
        />

        <div className="relative z-10 mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-8 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:gap-8 lg:py-16">
          <div className="animate-fade-up lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-4 py-1.5 text-xs font-semibold text-[var(--color-primary)] shadow-sm">
              <Sparkles className="h-3.5 w-3.5" />
              <span>SWAYYSL · Discover Local</span>
            </div>

            <h1 className="font-serif-display mt-5 max-w-2xl text-4xl font-bold leading-[1.08] tracking-tight text-[var(--color-text)] sm:text-5xl lg:text-[3.5rem]">
              Good finds. Right around you.
            </h1>

            <p className="mt-4 max-w-xl text-base leading-relaxed text-[var(--color-text-muted)] sm:text-lg">
              Discover unique local deals, shop your favourite categories, or give your pre-loved finds a new home.
            </p>

            <div className="mt-6 flex max-w-xl flex-wrap gap-2">
              {QUICK_TAGS.map((tag) => (
                <Link
                  key={tag.label}
                  to={`/?category=${encodeURIComponent(tag.category)}#listings-results`}
                  className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-3.5 py-1.5 text-xs font-medium text-[var(--color-text)] shadow-xs transition hover:-translate-y-0.5 hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
                >
                  {tag.label}
                </Link>
              ))}
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <Link
                to="/register"
                onMouseEnter={() => prefetchRoute('/register')}
                onFocus={() => prefetchRoute('/register')}
                className="btn-primary inline-flex items-center gap-2 rounded-full px-6 py-3.5 text-sm font-semibold shadow-lg transition hover:-translate-y-0.5"
              >
                <span>Start Buying &amp; Selling</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/voice-assistant"
                onMouseEnter={() => prefetchRoute('/voice-assistant')}
                onFocus={() => prefetchRoute('/voice-assistant')}
                className="btn-soft inline-flex items-center gap-2 rounded-full px-6 py-3.5 text-sm font-semibold shadow-sm transition hover:-translate-y-0.5"
              >
                <Mic className="h-4 w-4 text-[var(--color-primary)]" />
                <span>Try Voice Assistant</span>
              </Link>
            </div>

            <p className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-[var(--color-text-muted)]">
              <span>Verified Local Sellers</span>
              <span aria-hidden="true" className="text-[var(--color-primary)]">•</span>
              <span>AI Voice Search</span>
              <span aria-hidden="true" className="text-[var(--color-primary)]">•</span>
              <span>Direct Real-Time Chat</span>
            </p>
          </div>

          {/* Balanced Hero Featured Spotlight Box */}
          <div className="animate-fade-up lg:col-span-5">
            <div className="mx-auto w-full max-w-[20.5rem] overflow-hidden rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)]/96 p-3 shadow-[0_20px_50px_-15px_rgba(142,21,73,0.3)] lg:mx-0 lg:translate-x-6 lg:translate-y-9 xl:translate-x-8">
              <div className="flex items-center justify-between px-1.5 pt-0.5 pb-2">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--color-primary)]" />
                  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-muted)]">
                    Featured Spotlight
                  </span>
                </div>
                <Link
                  to="/?category=Electronics#listings-results"
                  className="inline-flex items-center gap-0.5 text-xs font-semibold text-[var(--color-primary)] transition hover:underline"
                >
                  <span>Tech</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]">
                <ViewportVideo
                  poster="/images/hero-speaker-poster.jpg"
                  aria-label="Featured Bluetooth speaker interactive showcase"
                  className="aspect-[4/3] w-full object-cover"
                  sources={[
                    { src: '/videos/hero-speaker-preview.mp4', type: 'video/mp4' },
                    {
                      src: 'https://v1.pinimg.com/videos/mc/720p/0a/85/78/0a85789a7fabac2c3701e7d672186348.mp4',
                      type: 'video/mp4',
                    },
                  ]}
                />
              </div>

              <div className="flex items-center justify-between gap-2 px-1.5 pt-2.5 pb-0.5">
                <div className="min-w-0">
                  <p className="font-serif-display truncate text-sm font-bold text-[var(--color-text)]">
                    Find your next favourite.
                  </p>
                  <p className="truncate text-[11px] text-[var(--color-text-muted)]">
                    Curated audio &amp; drops
                  </p>
                </div>
                <a
                  href="https://in.pinterest.com/pin/1147573548775264820/"
                  target="_blank"
                  rel="noreferrer"
                  className="btn-soft shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold"
                >
                  Source
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Shop by Category — Tactile 3D Pastel Cards + Popular Spotlight */}
      <section
        id="shop-categories"
        className="relative mx-auto max-w-7xl scroll-mt-24 px-4 py-12 sm:px-6"
      >
        {/* Subtle decorative background accents matching editorial mockup */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 left-4 hidden flex-col gap-1.5 opacity-75 sm:flex"
        >
          <span className="h-1 w-7 rotate-[28deg] rounded-full bg-pink-400/80" />
          <span className="ml-3 h-1 w-5 rotate-[10deg] rounded-full bg-pink-300/80" />
          <span className="h-1 w-6 -rotate-[18deg] rounded-full bg-pink-400/70" />
        </div>
        <img
          src="/images/cat-bags-3d.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute -top-3 right-6 hidden h-20 w-20 object-contain drop-shadow-md mix-blend-multiply dark:hidden lg:block"
        />

        {/* Header */}
        <div className="mx-auto max-w-2xl text-center">
          <div className="flex items-center justify-center gap-4">
            <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[var(--color-border)]" />
            <h2 className="font-serif-display inline-flex items-center gap-2.5 text-2xl font-bold text-[var(--color-text)] sm:text-[1.75rem]">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#e91e63] to-[#f43f5e] text-white shadow-sm">
                <ShoppingBag className="h-4 w-4" />
              </span>
              <span>Shop by Category</span>
              <Heart className="h-4 w-4 fill-[var(--color-primary)] text-[var(--color-primary)]" />
            </h2>
            <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[var(--color-border)]" />
          </div>
          <p className="mt-1.5 text-xs text-[var(--color-text-muted)] sm:text-sm">
            Explore thousands of products across your favourite categories
          </p>
        </div>

        {/* Carousel Track with Left / Right Arrows */}
        <div className="relative mt-8">
          <button
            type="button"
            aria-label="Scroll categories left"
            onClick={() => categoryTrackRef.current?.scrollBy({ left: -280, behavior: 'smooth' })}
            className="absolute -left-2 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] shadow-md transition hover:scale-105 hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] sm:flex"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <div
            ref={categoryTrackRef}
            className="grid grid-cols-2 gap-3.5 sm:flex sm:flex-nowrap sm:gap-3.5 sm:overflow-x-auto sm:pt-3 sm:pb-2 sm:[scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:grid lg:grid-cols-8"
          >
            {CATEGORIES.map((cat, idx) => {
              const isSelected = selectedCatCard
                ? selectedCatCard === cat.name
                : categoryFilter
                  ? categoryFilter.toLowerCase() === cat.backendCategory.toLowerCase()
                  : Boolean(cat.popular);

              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => handleCategoryCardSelect(cat)}
                  style={{ animationDelay: `${idx * 45}ms` }}
                  className={`animate-fade-up group relative flex min-w-[140px] flex-col rounded-[22px] border p-2.5 text-center transition duration-200 hover:-translate-y-1 ${
                    isSelected
                      ? 'border-emerald-400 bg-gradient-to-b from-emerald-50/90 via-white to-white shadow-[0_12px_28px_-10px_rgba(16,185,129,0.45)] ring-2 ring-emerald-400/40 dark:from-emerald-950/40 dark:via-[var(--color-surface)] dark:to-[var(--color-surface)]'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)]/95 shadow-sm hover:border-[var(--color-primary)] hover:shadow-md'
                  }`}
                >
                  {isSelected && (
                    <span className="absolute -top-2.5 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-gradient-to-r from-emerald-500 to-green-500 px-2.5 py-0.5 text-[10px] font-bold text-white shadow-sm">
                      {categoryFilter || selectedCatCard ? (
                        <>
                          <Check className="h-2.5 w-2.5" /> Selected
                        </>
                      ) : (
                        <>
                          <Flame className="h-2.5 w-2.5 fill-amber-300 text-amber-200" /> Popular
                        </>
                      )}
                    </span>
                  )}

                  <div
                    className={`relative aspect-square w-full overflow-hidden rounded-2xl ${
                      isSelected
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/30'
                        : 'bg-[var(--color-surface-soft)]/70'
                    }`}
                  >
                    <img
                      src={cat.image}
                      alt={cat.name}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute right-2 bottom-2 flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-r from-[#e91e63] to-[#f43f5e] text-white shadow-md transition-transform duration-200 group-hover:scale-110"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>

                  <p className="mt-2.5 truncate text-sm font-bold text-[var(--color-text)] group-hover:text-[var(--color-primary)]">
                    {cat.name}
                  </p>
                  <p className="mb-0.5 truncate text-[11px] font-medium text-[var(--color-text-subtle)]">
                    {cat.tag}
                  </p>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-label="Scroll categories right"
            onClick={() => categoryTrackRef.current?.scrollBy({ left: 280, behavior: 'smooth' })}
            className="absolute -right-2 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] shadow-md transition hover:scale-105 hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] sm:flex"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* Active Approved Marketplace Listings + Split Frosted Filter Card */}
      <section id="listings-results" className="mx-auto max-w-7xl scroll-mt-24 px-4 pb-12 sm:px-6">
        <div className="overflow-hidden rounded-3xl border border-[var(--color-border)] bg-[var(--color-surface)]/98 shadow-[0_12px_34px_-12px_rgba(233,30,99,0.16)]">
          {/* Top Gradient Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-[var(--color-surface-soft)]/85 via-[var(--color-surface)]/80 to-[var(--color-surface-soft)]/70 px-5 py-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#e91e63] to-[#f43f5e] text-white shadow-md">
                <MapPin className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-serif-display text-xl font-bold text-[var(--color-text)] sm:text-2xl">
                  <span className="text-[var(--color-primary)]">Matching</span> Local Listings
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  {queryTerm || categoryFilter || cityFilter || latFilter
                    ? `Filtered by ${[categoryFilter, queryTerm, cityFilter || (latFilter ? `GPS ${radiusFilter || 10} km` : ''), pincodeFilter].filter(Boolean).join(' · ')}`
                    : 'Find verified products near you in your city'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleUseMyLocation}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text)] shadow-xs transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
              >
                <Crosshair className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                <span>Use My Location</span>
              </button>
              <button
                type="button"
                onClick={handleSaveCurrentSearch}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text)] shadow-xs transition hover:border-[var(--color-primary)]"
              >
                <Bell className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                <span>Save Alert</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCondition('ALL');
                  setMinPrice('');
                  setMaxPrice('');
                  setIncludeSold(false);
                  setSort('featured');
                  setSelectedCatCard('');
                  setSavedNotice('');
                  setSearchParams({});
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text)] shadow-xs transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
              >
                <Filter className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                <span>Clear Filters</span>
              </button>
            </div>
          </div>

          {/* Bottom Interactive Pill Filter Strip */}
          <div className="flex flex-wrap items-center gap-2.5 border-t border-[var(--color-border)]/80 bg-[var(--color-surface)] px-5 py-3.5 text-xs">
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />

            <select
              value={categoryFilter}
              onChange={(e) => {
                setSelectedCatCard('');
                updateSearchParam({ category: e.target.value || null });
              }}
              aria-label="Category filter"
              className="market-input rounded-full px-3.5 py-1.5 font-medium"
            >
              <option value="">All Categories</option>
              {FILTER_CATEGORY_OPTIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-input)] px-3 py-1">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" />
              <select
                value={cityFilter}
                onChange={(e) => updateSearchParam({ city: e.target.value || null })}
                aria-label="City filter"
                className="bg-transparent pr-1 text-xs font-medium text-[var(--color-text)] focus:outline-none"
              >
                <option value="">All Cities</option>
                {[
                  ...(cityFilter && !DEFAULT_CITY_OPTIONS.includes(cityFilter) ? [cityFilter] : []),
                  ...DEFAULT_CITY_OPTIONS,
                ].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-input)] px-3 py-1">
              <Compass className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" />
              <select
                value={radiusFilter || '10'}
                onChange={(e) => updateSearchParam({ radiusKm: e.target.value || null })}
                aria-label="Distance radius"
                className="bg-transparent pr-1 text-xs font-medium text-[var(--color-text)] focus:outline-none"
              >
                <option value="5">Within 5 km</option>
                <option value="10">Within 10 km</option>
                <option value="25">Within 25 km</option>
                <option value="50">Within 50 km</option>
                <option value="">Any Distance</option>
              </select>
            </div>

            <div className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-input)] px-3 py-1">
              <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" />
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label="Sort listings"
                className="bg-transparent pr-1 text-xs font-medium text-[var(--color-text)] focus:outline-none"
              >
                <option value="featured">Sort: Featured First</option>
                <option value="newest">Sort: Newly Added</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="popular">Most Popular</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setShowMoreFilters((v) => !v)}
              className="btn-soft rounded-full px-3 py-1.5 text-[11px] font-semibold"
            >
              {showMoreFilters ? 'Hide ₹ / Condition' : '₹ Price & Condition'}
            </button>

            <label className="ml-auto flex cursor-pointer items-center gap-2 font-semibold text-[var(--color-text)]">
              <input
                type="checkbox"
                checked={includeSold}
                onChange={(e) => setIncludeSold(e.target.checked)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={`flex h-4.5 w-4.5 items-center justify-center rounded-md border transition ${
                  includeSold
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-emerald-500/60 bg-emerald-50 text-transparent dark:bg-emerald-950/30'
                }`}
              >
                <Check className="h-3 w-3 stroke-[3]" />
              </span>
              <span>Show Sold Items</span>
            </label>
          </div>

          {/* Optional Compact Drawer for Price Range & Condition */}
          {showMoreFilters && (
            <div className="flex flex-wrap items-center gap-2.5 border-t border-[var(--color-border)]/60 bg-[var(--color-surface-soft)]/35 px-5 py-2.5 text-xs">
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
                aria-label="Condition filter"
                className="market-input rounded-full px-3 py-1.5 font-medium"
              >
                <option value="ALL">All Conditions</option>
                <option value="New">New</option>
                <option value="Like New">Like New</option>
                <option value="Good">Good</option>
                <option value="Fair">Fair</option>
              </select>
              <input
                type="number"
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                placeholder="Min ₹"
                className="market-input w-28 rounded-full px-3 py-1.5"
              />
              <input
                type="number"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Max ₹"
                className="market-input w-28 rounded-full px-3 py-1.5"
              />
            </div>
          )}
        </div>

        {savedNotice && (
          <div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4" /> {savedNotice}
            </span>
            <Link to="/saved-searches" className="underline">
              Manage Alerts
            </Link>
          </div>
        )}

        {listingsError && (
          <div
            role="alert"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/35 dark:text-rose-200"
          >
            <span>{listingsError}</span>
            <button
              type="button"
              onClick={() => setReloadTick((n) => n + 1)}
              className="rounded-full bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-rose-700"
            >
              Retry
            </button>
          </div>
        )}

        {loadingListings ? (
          <div className="mt-6">
            <ListingGridSkeleton count={8} />
          </div>
        ) : publicListings.length === 0 ? (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[var(--color-border)] bg-[var(--color-surface)]/98 px-5 py-4 shadow-[0_10px_28px_-12px_rgba(233,30,99,0.16)]">
            <div className="flex items-center gap-4">
              <img
                src="/images/empty-map-3d.jpg"
                alt="Local map pin"
                className="h-16 w-16 shrink-0 rounded-2xl object-contain mix-blend-multiply dark:mix-blend-normal"
              />
              <div>
                <p className="flex items-center gap-1.5 text-base font-bold text-[var(--color-text)]">
                  <span>No active listings match right now</span>
                  <span aria-hidden="true" className="text-[var(--color-primary)]">
                    ✦
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)] sm:text-sm">
                  Adjust filters above or publish a new listing to explore more in your area.
                </p>
              </div>
            </div>

            <div className="ml-auto flex items-center gap-4">
              <img
                src="/images/empty-shop-3d.jpg"
                alt="SWAYYSL Seller Storefront"
                className="hidden h-16 w-20 shrink-0 rounded-2xl object-contain mix-blend-multiply dark:mix-blend-normal sm:block"
              />
              <Link
                to="/seller/post-ad"
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-emerald-600 to-green-500 px-5 py-2.5 text-xs font-bold text-white shadow-[0_8px_20px_-6px_rgba(16,185,129,0.65)] transition hover:-translate-y-0.5 hover:from-emerald-700 hover:to-green-600 sm:text-sm"
              >
                <Megaphone className="h-4 w-4" />
                <span>Post Your Ad</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {publicListings.map((item) => (
              <ProductCard key={item._id} item={item} onQuickView={setQuickViewItem} />
            ))}
          </div>
        )}

        {/* Personalized & Rule-Based Discovery Tabs */}
        {(loadingDiscovery || hasAnyDiscoverySource || Boolean(discoveryError)) && (
          <div className="mt-12 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-serif-display text-2xl font-bold text-[var(--color-text)]">
                  Curated Discovery Feed
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  {discovery.engine === 'rule_based_personalized'
                    ? 'Personalized rule-based picks from your browsing & saved search activity'
                    : 'Popular trending, fresh & budget-friendly picks across SWAYYSL'}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {(
                  [
                    ['recommended', 'Recommended for You'],
                    ['trending', 'Trending Now'],
                    ['newlyAdded', 'Newly Added'],
                    ['budgetFriendly', 'Under ₹20,000'],
                    ['nearby', 'Nearby Deals'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDiscoverTab(key)}
                    className={`rounded-full px-3.5 py-1.5 font-semibold transition ${
                      discoverTab === key ? 'btn-primary' : 'btn-soft'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {loadingListings || loadingDiscovery ? (
              <ListingGridSkeleton count={4} />
            ) : discoveryError && !hasAnyDiscoverySource ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/35 dark:text-amber-200"
              >
                <span>{discoveryError}</span>
                <button
                  type="button"
                  onClick={() => setReloadTick((n) => n + 1)}
                  className="rounded-full bg-amber-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-amber-700"
                >
                  Retry
                </button>
              </div>
            ) : activeDiscoveryItems.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[var(--color-border)] bg-[var(--color-surface)]/98 px-5 py-4 shadow-[0_10px_28px_-12px_rgba(233,30,99,0.12)]">
                <div className="flex items-center gap-3.5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
                    <Sparkles className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-[var(--color-text)]">
                      Discover more products as new listings arrive.
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                      All available items matching this category are already displayed in Matching Local Listings above.
                    </p>
                  </div>
                </div>
                <Link
                  to="/seller/post-ad"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-soft)] px-4 py-2 text-xs font-bold text-[var(--color-primary)] transition hover:opacity-90"
                >
                  <Megaphone className="h-3.5 w-3.5" />
                  <span>Post Your Ad</span>
                </Link>
              </div>
            ) : (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {activeDiscoveryItems.slice(0, 4).map((item) => (
                  <ProductCard key={`${discoverTab}-${item._id}`} item={item} onQuickView={setQuickViewItem} />
                ))}
              </div>
            )}

            {deduplicatedDiscovery.recentlyViewed.length > 0 && (
              <div className="pt-4">
                <h3 className="font-serif-display mb-3 text-lg font-bold text-[var(--color-text)]">
                  Recently Viewed
                </h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {deduplicatedDiscovery.recentlyViewed.slice(0, 4).map((item) => (
                    <ProductCard key={`rv-${item._id}`} item={item} onQuickView={setQuickViewItem} />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Interactive AI Voice Intelligence Showcase (Matching Boy Reference UI) */}
      <section className="cv-auto mx-auto max-w-7xl px-4 pb-14 sm:px-6">
        <div className="relative overflow-hidden rounded-[2rem] border border-[var(--color-border)] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--color-hero-from)_90%,transparent)_0%,color-mix(in_srgb,var(--color-bg)_96%,transparent)_48%,color-mix(in_srgb,var(--color-hero-via)_88%,transparent)_100%)] p-5 shadow-[0_20px_55px_-22px_rgba(233,30,99,0.28)] sm:p-8 lg:p-10">
          {/* Top Floating Badges + Centered Title */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/?sort=featured"
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/96 px-3.5 py-1.5 text-[11px] font-semibold text-[var(--color-text)] shadow-xs transition hover:border-[var(--color-primary)]"
            >
              <MapPin className="h-3.5 w-3.5 text-[var(--color-primary)]" />
              <span>Find Nearby Products</span>
            </Link>

            <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-soft)] px-4 py-1 text-[11px] font-bold text-[var(--color-primary)] shadow-xs">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Smart Search, Smarter Shopping</span>
            </div>

            <Link
              to="/safety"
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/96 px-3.5 py-1.5 text-[11px] font-semibold text-[var(--color-text)] shadow-xs transition hover:border-emerald-600"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              <span>Safe &amp; Secure Shopping</span>
            </Link>
          </div>

          <div className="mt-5 text-center">
            <h2 className="font-serif-display inline-flex flex-wrap items-center justify-center gap-2 text-2xl font-bold text-[var(--color-text)] sm:text-4xl">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600/15 text-emerald-700">
                <Mic className="h-5 w-5" />
              </span>
              <span>AI Voice Intelligence</span>
            </h2>
            <p className="mt-2 text-sm text-[var(--color-text-muted)]">
              Just speak &amp; find anything on <span className="font-bold text-[var(--color-primary)]">SWAYYSL</span> – in Hindi, English or Hinglish!
            </p>
          </div>

          {/* Main 2-Card Split Featuring the Exact SWAYYSL Hoodie Boy */}
          <div className="mt-8 grid items-stretch gap-6 lg:grid-cols-12">
            {/* LEFT CARD: Hoodie Boy + Live Voice Search Controls */}
            <div className="market-card relative grid overflow-hidden p-4 sm:grid-cols-12 sm:p-6 lg:col-span-7">
              {/* Same SWAYYSL Hoodie Boy */}
              <div className="relative flex flex-col items-center justify-end sm:col-span-5">
                <div className="relative w-full max-w-[240px] overflow-hidden rounded-3xl border border-[var(--color-border)] bg-[#fff3f8] shadow-md">
                  <img
                    src="/images/ai-voice-boy.jpg"
                    alt="SWAYYSL AI Voice Assistant boy wearing pink SWAYYSL hoodie and headphones"
                    className="animate-float-slow h-full w-full object-cover object-top"
                  />
                  <div className="absolute right-2.5 bottom-2.5 left-2.5 rounded-xl border border-white/60 bg-white/96 px-2.5 py-1.5 text-center text-[10px] font-bold text-[#241321] shadow-sm">
                    “iPhone 15 under 15k in {aiCity || 'Indore'}”
                  </div>
                </div>
              </div>

              {/* Voice Prompts + Pulsing Mic Button + Quick Chips */}
              <div className="mt-5 flex flex-col justify-between sm:col-span-7 sm:mt-0 sm:pl-6">
                <div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#ff4d8d] to-[#e91e63] px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white shadow-xs">
                    <Zap className="h-3 w-3" />
                    Live Voice Search
                  </span>

                  <h3 className="font-serif-display mt-3 text-2xl font-bold leading-snug text-[var(--color-text)] sm:text-[1.7rem]">
                    Speak in{' '}
                    <span className="text-[var(--color-primary)]">Hindi</span>,{' '}
                    <span className="text-emerald-600 dark:text-emerald-400">English</span>, or{' '}
                    <span className="text-[var(--color-primary)]">Hinglish</span>
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-text-muted)]">
                    Find products, categories or anything you need with the power of voice!
                  </p>

                  {/* Center Pulsing Mic + Try Saying Pill */}
                  <div className="mt-5 flex flex-wrap items-center gap-4">
                    <Link
                      to="/voice-assistant"
                      aria-label="Start Voice Search in AI Assistant"
                      className="group relative flex h-16 w-16 shrink-0 items-center justify-center"
                    >
                      <span className="animate-pulse-ring absolute inset-0 rounded-full bg-[var(--color-primary)]/40" />
                      <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-[#ff4d8d] to-[#c2185b] text-white shadow-lg transition group-hover:scale-105">
                        <Mic className="h-6 w-6" />
                      </span>
                    </Link>

                    <div className="min-w-0 flex-1 rounded-2xl border border-emerald-500/25 bg-[var(--color-surface-soft)]/80 px-3.5 py-2.5 text-xs">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        Try saying... ({activeVoice.lang})
                      </p>
                      <p className="mt-0.5 line-clamp-2 font-semibold italic text-[var(--color-text)]">
                        {activeVoice.query}
                      </p>
                    </div>
                  </div>

                  {/* Animated Waveform + Language Switchers */}
                  <div className="mt-4 flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-input)] px-3 py-2">
                    <Volume2 className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                    <div className="flex flex-1 items-center gap-1">
                      {WAVE_BARS.map((height, i) => (
                        <span
                          key={i}
                          style={{
                            height: `${Math.round((height / 100) * 20)}px`,
                            animationDelay: `${i * 80}ms`,
                          }}
                          className="animate-wave-bar w-1.5 flex-1 rounded-full bg-[var(--color-primary)]"
                        />
                      ))}
                    </div>
                    <span className="rounded-full bg-[var(--color-surface-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--color-primary)]">
                      {activeVoice.intent}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {VOICE_EXAMPLES.map((ex, i) => (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => setActiveVoiceIdx(i)}
                        className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                          i === activeVoiceIdx ? 'btn-primary' : 'btn-soft'
                        }`}
                      >
                        {ex.lang}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quick Voice Shortcut Chips */}
                <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                  {[
                    { label: 'Mobile Phones', category: 'Mobiles & Tablets' },
                    { label: 'Second Hand Cars', category: 'Vehicles' },
                    { label: 'Trendy Clothes', category: 'Fashion' },
                    { label: 'Any Product', category: 'ALL' },
                  ].map((chip) => (
                    <Link
                      key={chip.label}
                      to={
                        chip.category === 'ALL'
                          ? '/?sort=featured#listings-results'
                          : `/?category=${encodeURIComponent(chip.category)}#listings-results`
                      }
                      className="inline-flex items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[11px] font-semibold text-[var(--color-text)] shadow-xs transition hover:-translate-y-0.5 hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
                    >
                      {chip.label}
                    </Link>
                  ))}
                </div>
              </div>
            </div>

            {/* RIGHT CARD: Interactive Structured AI Search (Live Filter Controls) */}
            <div className="market-card flex flex-col justify-between p-5 sm:p-6 lg:col-span-5">
              <div>
                <div className="flex items-start justify-between gap-2 border-b border-[var(--color-border)] pb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
                      <Layers className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="font-serif-display text-lg font-bold text-[var(--color-text)]">
                        Structured AI Search
                      </h3>
                      <p className="text-[11px] text-[var(--color-text-muted)]">
                        Get precise results with advanced filters
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyStructuredAiSearch}
                    className="btn-soft inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold text-[var(--color-primary)]"
                  >
                    <Target className="h-3.5 w-3.5" />
                    <span>Search Product</span>
                  </button>
                </div>

                {/* 2x2 Real Filter Selectors */}
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-input)] p-3 text-xs">
                    <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-subtle)]">
                      <Smartphone className="h-3.5 w-3.5 text-[var(--color-primary)]" /> Category
                    </span>
                    <select
                      value={aiCategory}
                      onChange={(e) => setAiCategory(e.target.value)}
                      className="mt-1 w-full bg-transparent text-xs font-bold text-[var(--color-text)] outline-none"
                    >
                      <option value="ALL">All Categories</option>
                      <option value="Mobiles & Tablets">Mobiles &amp; Tablets</option>
                      <option value="Electronics">Electronics</option>
                      <option value="Computers & Laptops">Computers &amp; Laptops</option>
                      <option value="Vehicles">Vehicles</option>
                      <option value="Furniture">Furniture</option>
                      <option value="Fashion">Fashion</option>
                      <option value="Home Appliances">Home Appliances</option>
                    </select>
                  </label>

                  <label className="block rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-input)] p-3 text-xs">
                    <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-subtle)]">
                      <IndianRupee className="h-3.5 w-3.5 text-emerald-600" /> Max Budget
                    </span>
                    <select
                      value={aiMaxBudget}
                      onChange={(e) => setAiMaxBudget(e.target.value)}
                      className="mt-1 w-full bg-transparent text-xs font-bold text-[var(--color-text)] outline-none"
                    >
                      <option value="">Any Budget</option>
                      <option value="5000">Under ₹5,000</option>
                      <option value="15000">Under ₹15,000</option>
                      <option value="30000">Under ₹30,000</option>
                      <option value="75000">Under ₹75,000</option>
                    </select>
                  </label>

                  <label className="block rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-input)] p-3 text-xs">
                    <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-subtle)]">
                      <MapPin className="h-3.5 w-3.5 text-[var(--color-primary)]" /> City
                    </span>
                    <input
                      type="text"
                      value={aiCity}
                      onChange={(e) => setAiCity(e.target.value)}
                      placeholder="Indore"
                      className="mt-1 w-full bg-transparent text-xs font-bold text-[var(--color-text)] outline-none"
                    />
                  </label>

                  <label className="block rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-input)] p-3 text-xs">
                    <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-subtle)]">
                      <Tag className="h-3.5 w-3.5 text-[var(--color-primary)]" /> Condition
                    </span>
                    <select
                      value={aiCondition}
                      onChange={(e) => setAiCondition(e.target.value)}
                      className="mt-1 w-full bg-transparent text-xs font-bold text-[var(--color-text)] outline-none"
                    >
                      <option value="ALL">Any Condition</option>
                      <option value="New">New</option>
                      <option value="Like New">Like New</option>
                      <option value="Good">Good (Used)</option>
                      <option value="Fair">Fair</option>
                    </select>
                  </label>
                </div>

                <div className="mt-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-soft)] px-3.5 py-2.5 text-xs text-[var(--color-text)]">
                  <span className="font-bold text-[var(--color-primary)]">✨ Assistant: </span>
                  {activeVoice.reply}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                <Link
                  to="/voice-assistant"
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-emerald-600 to-teal-700 px-5 py-3 text-xs font-extrabold text-white shadow-md transition hover:-translate-y-0.5 hover:brightness-105"
                >
                  <Search className="h-4 w-4" />
                  <span>Open Voice Assistant</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <button
                  type="button"
                  onClick={handleApplyStructuredAiSearch}
                  className="btn-soft rounded-full px-4 py-3 text-xs font-bold text-[var(--color-primary)] transition hover:-translate-y-0.5"
                >
                  Apply Filters
                </button>
              </div>
            </div>
          </div>

          {/* Bottom Compact Voice Strip with Mascot Bot (Image 3 Bottom Strip) */}
          <div className="market-card mt-5 flex flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <Link
                to="/voice-assistant"
                className="btn-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-sm"
                aria-label="Launch AI Voice Assistant"
              >
                <Mic className="h-4 w-4" />
              </Link>
              <div>
                <p className="font-serif-display text-sm font-bold text-[var(--color-text)]">
                  ✨ AI Voice Intelligence
                </p>
                <p className="text-[11px] text-[var(--color-text-muted)]">Speak in Hindi, English, or Hinglish</p>
              </div>
            </div>

            <Link
              to="/voice-assistant"
              className="flex min-w-[230px] flex-1 items-center justify-between gap-3 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-input)] py-1.5 pr-1.5 pl-4 text-xs transition hover:border-[var(--color-primary)]"
            >
              <span className="truncate text-[var(--color-text-muted)]">
                Try saying: “Find second hand mobile near me”
              </span>
              <span className="btn-primary flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-xs">
                <Mic className="h-3.5 w-3.5" />
              </span>
            </Link>

            <Link to="/voice-assistant" className="hidden items-center gap-3 md:flex">
              <div className="text-right text-[11px]">
                <p className="font-bold text-[var(--color-text)]">⚡ Voice Search</p>
                <p className="font-semibold text-[var(--color-primary)]">Find, Compare, Buy Faster</p>
              </div>
              <img
                src="/images/voice-bot-3d.jpg"
                alt="SWAYYSL 3D voice assistant bot"
                className="animate-float-slow h-11 w-11 rounded-2xl border border-[var(--color-border)] object-cover shadow-xs"
              />
            </Link>
          </div>
        </div>
      </section>

      {/* Cuberto-Inspired Dark Pink Selected Work Section */}
      <section className="cv-auto relative my-4 overflow-hidden rounded-[2.25rem] bg-[linear-gradient(155deg,#8e1549_0%,#74103c_52%,#590c2e_100%)] py-16 text-white shadow-xl sm:rounded-[3.5rem] sm:py-24 lg:rounded-[4.5rem] lg:py-28">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(255,92,153,0.22),_transparent_65%)]"
        />
        <div className="relative mx-auto max-w-6xl px-5 sm:px-8 lg:px-10">
          <div className="mb-12 sm:mb-20 lg:mb-24">
            <h2
              style={{ fontFamily: '"Plus Jakarta Sans", Inter, system-ui, sans-serif' }}
              className="text-4xl font-medium tracking-[-0.03em] text-white sm:text-6xl lg:text-[4.75rem]"
            >
              Selected work
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-12 md:grid-cols-2 md:gap-16 lg:gap-24">
            <div className="flex flex-col gap-12 md:gap-20 lg:gap-24">
              {SELECTED_WORK_LEFT.map((item) => (
                <SelectedWorkCard key={item.id} item={item} />
              ))}
            </div>
            <div className="flex flex-col gap-12 md:mt-28 md:gap-20 lg:mt-36 lg:gap-24">
              {SELECTED_WORK_RIGHT.map((item) => (
                <SelectedWorkCard key={item.id} item={item} />
              ))}
              <div className="border-t border-[#f5a3c7]/25 pt-8">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#ffc2dc]/80">
                  Curated Showcase
                </p>
                <p className="mt-3 max-w-md text-lg leading-relaxed text-white/85 sm:text-xl">
                  Every piece in motion — verified rides, curated fashion drops and sculptural living designs across SWAYYSL.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-16 flex justify-center sm:mt-24">
            <Link
              to="/?sort=featured#listings-results"
              className="inline-flex items-center justify-center rounded-full border border-[#ffc2dc]/45 px-8 py-4 text-sm font-medium text-white transition-all duration-300 hover:border-white hover:bg-white hover:text-[#6e0f38] sm:text-base"
            >
              View all projects
            </Link>
          </div>
        </div>
      </section>

      {/* Curated Editorial Photo Banners */}
      <section className="mx-auto max-w-7xl px-4 pt-12 pb-12 sm:px-6">
        <div className="grid gap-5 md:grid-cols-3">
          {CURATED_BANNERS.map((banner) => (
            <Link
              key={banner.title}
              to={banner.to}
              className="market-card group flex items-center gap-4 overflow-hidden p-4 transition hover:-translate-y-0.5 hover:border-[var(--color-primary)]"
            >
              <div className="flex-1">
                <h3 className="font-serif-display text-lg font-bold text-[var(--color-text)]">
                  {banner.title}
                </h3>
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">{banner.desc}</p>
                <span className="btn-soft mt-3 inline-flex items-center gap-1 rounded-full px-3.5 py-1 text-xs font-semibold">
                  Explore <ArrowRight className="h-3 w-3" />
                </span>
              </div>
              <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-[var(--color-border)]">
                <img
                  src={banner.image}
                  alt={banner.title}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                />
              </div>
            </Link>
          ))}
        </div>

        <div className="mt-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--color-primary)]">
                The road is calling
              </p>
              <h3 className="font-serif-display mt-1.5 text-2xl font-bold text-[var(--color-text)] sm:text-3xl">
                Find a ride that moves you.
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-muted)]">
                Explore automotive inspiration, then discover your next ride on SWAYYSL.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                to="/?category=Vehicles#listings-results"
                className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
              >
                <span>Explore Rides</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <a
                href="https://in.pinterest.com/pin/299841287702900149/"
                target="_blank"
                rel="noreferrer"
                className="btn-soft inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
              >
                <span>Source on Pinterest</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          <div className="mt-5 h-[210px] overflow-hidden rounded-3xl border border-[var(--color-border)] bg-black shadow-lg sm:h-[340px] md:h-[410px] lg:h-[500px] xl:h-[540px]">
            <ViewportVideo
              poster="/images/road-calling-poster.jpg"
              aria-label="The road is calling automotive showcase video banner"
              className="h-full w-full object-cover object-center"
              sources={[
                { src: '/videos/road-calling-banner.mp4', type: 'video/mp4' },
                {
                  src: 'https://v1.pinimg.com/videos/mc/720p/c9/8f/5d/c98f5d08a07218148f56dcf2873f2002.mp4',
                  type: 'video/mp4',
                },
              ]}
            />
          </div>
        </div>
      </section>

      {/* Premium 4-Panel Marketplace Showcase (Customer, Seller, Admin, Super Admin) */}
      <section className="cv-auto mx-auto max-w-7xl px-4 pb-16 sm:px-6">
        <div className="market-card overflow-hidden p-5 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-6">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#ff4d8d] to-[#c2185b] text-white shadow-md">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <div>
                <h2 className="font-serif-display text-2xl font-bold text-[var(--color-text)]">
                  Panel Marketplace · Safe Local Trading
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Choose your role to get started with SWAYYSL · Verified Customer, Seller, Admin &amp; Super Admin Panels
                </p>
              </div>
            </div>
            <Link
              to="/safety"
              onMouseEnter={() => prefetchRoute('/safety')}
              onFocus={() => prefetchRoute('/safety')}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#ff4d8d] to-[#e91e63] px-5 py-2.5 text-xs font-bold text-white shadow-md transition hover:-translate-y-0.5 hover:brightness-105"
            >
              <span>Trust &amp; Safety Center</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                title: 'Customer Panel',
                desc: 'Buy, compare products, track saved alerts and discover amazing deals near you.',
                to: '/buyer',
                cta: 'Open Customer Panel',
                image: '/images/panel-customer-3d.jpg',
                icon: Users,
                badgeTone: 'bg-pink-100 text-[#e91e63]',
                btnTone: 'bg-gradient-to-r from-[#ff4d8d] to-[#e91e63] text-white shadow-sm hover:brightness-105',
              },
              {
                title: 'Seller Panel',
                desc: 'List products in bulk or steps, grow your storefront and manage buyer leads.',
                to: '/seller',
                cta: 'Open Seller Panel',
                image: '/images/panel-seller-3d.jpg',
                icon: Store,
                badgeTone: 'bg-emerald-100 text-emerald-700',
                btnTone: 'bg-gradient-to-r from-emerald-600 to-teal-700 text-white shadow-sm hover:brightness-105',
              },
              {
                title: 'Admin Panel',
                desc: 'Verify seller KYC, moderate marketplace listings, users and dispute reviews.',
                to: '/admin',
                cta: 'Open Admin Panel',
                image: '/images/panel-admin-3d.jpg',
                icon: Shield,
                badgeTone: 'bg-slate-200 text-slate-800',
                btnTone: 'bg-[#172033] text-white shadow-sm hover:bg-slate-800',
              },
              {
                title: 'Super Admin Panel',
                desc: 'Enterprise staff RBAC, immutable audit trails and global platform governance.',
                to: '/super-admin',
                cta: 'Open Super Admin Panel',
                image: '/images/panel-superadmin-3d.jpg',
                icon: Crown,
                badgeTone: 'bg-emerald-50 text-emerald-700',
                btnTone: 'border border-emerald-600/50 bg-[var(--color-surface)] text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300',
              },
            ].map((panel) => {
              const Icon = panel.icon;
              return (
                <Link
                  key={panel.title}
                  to={panel.to}
                  onMouseEnter={() => prefetchRoute(panel.to)}
                  onFocus={() => prefetchRoute(panel.to)}
                  className="group relative flex flex-col items-center justify-between rounded-3xl border border-[var(--color-border)] bg-[linear-gradient(180deg,var(--color-surface)_0%,var(--color-surface-soft)_100%)] p-5 text-center shadow-xs transition hover:-translate-y-1 hover:border-[var(--color-primary)] hover:shadow-lg"
                >
                  <span
                    className={`absolute top-4 right-4 flex h-8 w-8 items-center justify-center rounded-full shadow-xs ${panel.badgeTone}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>

                  <div className="flex flex-col items-center">
                    <div className="mt-2 h-24 w-24 overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[#fff3f8] shadow-sm transition-transform duration-300 group-hover:scale-105">
                      <img
                        src={panel.image}
                        alt={panel.title}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <h3 className="font-serif-display mt-4 text-lg font-bold text-[var(--color-text)] group-hover:text-[var(--color-primary)]">
                      {panel.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-text-muted)]">
                      {panel.desc}
                    </p>
                  </div>

                  <span
                    className={`mt-5 inline-flex w-full items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-bold transition ${panel.btnTone}`}
                  >
                    <span>{panel.cta}</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Quick View Modal */}
      {quickViewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="market-card relative w-full max-w-lg overflow-hidden p-5">
            <button
              type="button"
              onClick={() => setQuickViewItem(null)}
              aria-label="Close quick view"
              className="absolute top-3 right-3 rounded-full bg-white p-1.5 text-slate-700 shadow"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[var(--color-surface-soft)]">
                {quickViewItem.images?.[0] ? (
                  <img
                    src={resolveMediaUrl(quickViewItem.images[0].url)}
                    alt={quickViewItem.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center">
                    <Package className="h-8 w-8" />
                  </div>
                )}
              </div>
              <div className="space-y-2 text-xs">
                <span className="rounded-full bg-[var(--color-surface-soft)] px-2.5 py-0.5 font-bold text-[var(--color-primary)]">
                  {quickViewItem.condition}
                </span>
                <h3 className="font-serif-display text-lg font-bold">{quickViewItem.title}</h3>
                <p className="text-xl font-extrabold text-[var(--color-primary)]">
                  ₹{quickViewItem.price.toLocaleString('en-IN')}
                </p>
                <p className="line-clamp-3 text-[var(--color-text-muted)]">{quickViewItem.description}</p>
                <p className="inline-flex items-center gap-1 font-medium text-[var(--color-text-muted)]">
                  <MapPin className="h-3.5 w-3.5" /> {quickViewItem.location?.city}
                </p>
                <div className="pt-2">
                  <Link
                    to={`/listings/${quickViewItem._id}`}
                    onClick={() => setQuickViewItem(null)}
                    className="btn-primary inline-flex w-full items-center justify-center rounded-full py-2 font-bold"
                  >
                    View Full Listing &amp; Chat
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Floating Compare Bar */}
      {compareIds.length > 0 && (
        <div className="fixed right-4 bottom-20 z-40 flex items-center gap-3 rounded-2xl border border-emerald-500/40 bg-slate-900 px-4 py-2.5 text-xs text-white shadow-2xl md:bottom-5">
          <GitCompare className="h-4 w-4 text-emerald-400" />
          <span className="font-bold">{compareIds.length}/4 products selected</span>
          <Link to="/compare" className="rounded-full bg-emerald-600 px-3.5 py-1 font-bold text-white">
            Compare Now
          </Link>
          <button type="button" onClick={clearCompare} className="text-slate-400 hover:text-white">
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
