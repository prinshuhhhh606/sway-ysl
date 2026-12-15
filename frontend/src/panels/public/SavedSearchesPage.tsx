import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, BellOff, Edit3, Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { marketplaceApi, type SavedSearchItem } from '../../api/marketplace.api';
import { usePageMeta } from '../../utils/usePageMeta';
import { CardListSkeleton } from '../../components/common/SkeletonLoader';

export function SavedSearchesPage() {
  usePageMeta({
    title: 'Saved Searches & Smart Alerts · SWAYYSL',
    description: 'Manage your saved marketplace searches and automatic alert frequencies.',
  });

  const { isAuthenticated } = useAuth();
  const [searches, setSearches] = useState<SavedSearchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('ALL');
  const [city, setCity] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [frequency, setFrequency] = useState<'INSTANT' | 'DAILY' | 'WEEKLY'>('INSTANT');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const load = useCallback(async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    setError('');
    try {
      const res = await marketplaceApi.getSavedSearches();
      setSearches(res.data.data.savedSearches || []);
    } catch {
      setError('Could not load saved searches.');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError('');
    try {
      const res = await marketplaceApi.createSavedSearch({
        name: name.trim(),
        query: query.trim(),
        category,
        city: city.trim(),
        maxPrice: maxPrice ? Number(maxPrice) : null,
        frequency,
        alertsEnabled: true,
      });
      setName('');
      setQuery('');
      setMaxPrice('');
      setFeedback(
        `Saved "${res.data.data.savedSearch.name}" (${res.data.data.currentMatchCount} active match(es) right now).`
      );
      await load();
    } catch {
      setError('Could not save search alert.');
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <div className="market-card p-8">
          <Bell className="mx-auto h-10 w-10 text-[var(--color-primary)]" />
          <h1 className="font-serif-display mt-3 text-2xl font-bold">Saved Searches &amp; Alerts</h1>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">
            Sign in to save searches and receive non-duplicate alerts whenever new matching listings go live.
          </p>
          <Link to="/login" className="btn-primary mt-5 inline-block rounded-full px-6 py-2.5 text-xs font-bold">
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-10 sm:px-6">
      <div>
        <h1 className="font-serif-display text-3xl font-bold text-[var(--color-text)]">
          Saved Searches &amp; Smart Alerts
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Track categories, keywords, cities, and price caps with automatic deduplicated alerts.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-[var(--color-success-border)] bg-[var(--color-success-bg)] px-4 py-2.5 text-sm text-[var(--color-success-text)]">
          {feedback}
        </div>
      )}

      <form onSubmit={handleCreate} className="market-card grid gap-3 p-5 sm:grid-cols-6">
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Alert Name (e.g. Indore iPhones)"
          className="market-input rounded-xl px-3 py-2 text-xs sm:col-span-2"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Keywords (optional)"
          className="market-input rounded-xl px-3 py-2 text-xs"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="market-input rounded-xl px-3 py-2 text-xs"
        >
          <option value="ALL">All Categories</option>
          <option value="Mobiles & Tablets">Mobiles &amp; Tablets</option>
          <option value="Electronics">Electronics</option>
          <option value="Computers & Laptops">Computers &amp; Laptops</option>
          <option value="Vehicles">Vehicles</option>
          <option value="Furniture">Furniture</option>
          <option value="Home Appliances">Home Appliances</option>
          <option value="Fashion">Fashion</option>
          <option value="Books & Hobbies">Books &amp; Hobbies</option>
          <option value="Sports Equipment">Sports Equipment</option>
          <option value="Properties">Properties</option>
          <option value="Jobs">Jobs</option>
          <option value="Services">Services</option>
          <option value="Pets">Pets</option>
        </select>
        <input
          type="text"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          placeholder="City (e.g. Indore)"
          className="market-input rounded-xl px-3 py-2 text-xs"
        />
        <input
          type="number"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          placeholder="Max ₹"
          className="market-input rounded-xl px-3 py-2 text-xs"
        />
        <div className="flex gap-2 sm:col-span-6">
          <select
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as 'INSTANT' | 'DAILY' | 'WEEKLY')}
            className="market-input rounded-xl px-3 py-2 text-xs"
          >
            <option value="INSTANT">Instant Alerts</option>
            <option value="DAILY">Daily Digest</option>
            <option value="WEEKLY">Weekly Digest</option>
          </select>
          <button
            type="submit"
            className="btn-primary inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold"
          >
            <Plus className="h-4 w-4" /> Save Search
          </button>
        </div>
      </form>

      {loading ? (
        <CardListSkeleton rows={4} />
      ) : searches.length === 0 ? (
        <div className="market-card p-8 text-center text-sm text-[var(--color-text-muted)]">
          No saved searches yet. Create one above or click Save Search directly on the Homepage filter bar.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {searches.map((ss) => {
            const url = `/?q=${encodeURIComponent(ss.query || '')}&category=${encodeURIComponent(ss.category || 'ALL')}&city=${encodeURIComponent(ss.city || '')}${ss.maxPrice ? `&maxPrice=${ss.maxPrice}` : ''}`;
            return (
              <div key={ss._id} className="market-card flex flex-col justify-between gap-3 p-4 text-xs">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    {editingId === ss._id ? (
                      <div className="flex flex-1 gap-2">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="market-input flex-1 rounded-lg px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await marketplaceApi.updateSavedSearch(ss._id, { name: editName });
                              setEditingId(null);
                              await load();
                            } catch {
                              setError('Could not rename saved search.');
                            }
                          }}
                          className="btn-primary rounded-lg px-2.5 py-1 text-xs font-bold"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <h3 className="text-sm font-bold text-[var(--color-text)]">{ss.name}</h3>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(ss._id);
                        setEditName(ss.name);
                      }}
                      title="Rename search"
                      className="rounded-lg p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="mt-1 text-[var(--color-text-muted)]">
                    Category: <strong>{ss.category}</strong> · Query: {ss.query || 'Any'} · City:{' '}
                    {ss.city || 'All'} {ss.maxPrice ? `· ≤ ₹${ss.maxPrice.toLocaleString('en-IN')}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await marketplaceApi.updateSavedSearch(ss._id, {
                            alertsEnabled: !ss.alertsEnabled,
                          });
                          await load();
                        } catch {
                          setError('Could not update alert status.');
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold ${
                        ss.alertsEnabled
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {ss.alertsEnabled ? <Bell className="h-3 w-3" /> : <BellOff className="h-3 w-3" />}
                      {ss.alertsEnabled ? 'Alerts ON' : 'Paused'}
                    </button>
                    <select
                      value={ss.frequency}
                      onChange={async (e) => {
                        try {
                          await marketplaceApi.updateSavedSearch(ss._id, {
                            frequency: e.target.value as 'INSTANT' | 'DAILY' | 'WEEKLY',
                          });
                          await load();
                        } catch {
                          setError('Could not update alert frequency.');
                        }
                      }}
                      className="market-input rounded-full px-2.5 py-1 text-[11px]"
                    >
                      <option value="INSTANT">Instant</option>
                      <option value="DAILY">Daily</option>
                      <option value="WEEKLY">Weekly</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link to={url} className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold">
                      <Search className="h-3 w-3" /> Open Results
                    </Link>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await marketplaceApi.deleteSavedSearch(ss._id);
                          await load();
                        } catch {
                          setError('Could not delete saved search.');
                        }
                      }}
                      aria-label="Delete saved search"
                      className="rounded-full p-1.5 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
