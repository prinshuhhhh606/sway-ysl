import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, BellOff, Bookmark, Check, Edit3, Plus, Search, Trash2, X } from 'lucide-react';
import { marketplaceApi, type SavedSearchItem } from '../../api/marketplace.api';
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

const CATEGORIES = [
  'ALL',
  'Mobiles & Tablets',
  'Electronics',
  'Computers & Laptops',
  'Vehicles',
  'Furniture',
  'Home Appliances',
  'Fashion',
  'Books & Hobbies',
  'Sports Equipment',
  'Properties',
  'Jobs',
  'Services',
  'Pets',
];

export function CustomerSavedSearchesPage() {
  usePageMeta({
    title: 'Saved Searches · SWAYYSL',
    description: 'Manage your saved marketplace searches and automatic alert frequencies.',
  });

  const { pushToast } = useCustomerToast();
  const [searches, setSearches] = useState<SavedSearchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('ALL');
  const [city, setCity] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [frequency, setFrequency] = useState<'INSTANT' | 'DAILY' | 'WEEKLY'>('INSTANT');
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editFrequency, setEditFrequency] = useState<'INSTANT' | 'DAILY' | 'WEEKLY'>('INSTANT');
  const [deleteTarget, setDeleteTarget] = useState<SavedSearchItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await marketplaceApi.getSavedSearches();
      setSearches(res.data.data.savedSearches || []);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load saved searches.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      pushToast('Please enter a label for this saved search.', 'error');
      return;
    }
    setCreating(true);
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
      setCity('');
      setMaxPrice('');
      pushToast(
        `Saved "${res.data.data.savedSearch.name}" (${res.data.data.currentMatchCount} active match${
          res.data.data.currentMatchCount === 1 ? '' : 'es'
        } right now).`
      );
      await load();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not save search alert.'), 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleAlert = async (item: SavedSearchItem) => {
    try {
      await marketplaceApi.updateSavedSearch(item._id, {
        alertsEnabled: !item.alertsEnabled,
      });
      pushToast(!item.alertsEnabled ? 'Search alerts enabled.' : 'Search alerts paused.', 'info');
      await load();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update search alerts.'), 'error');
    }
  };

  const handleSaveEdit = async (id: string) => {
    if (!editName.trim()) {
      pushToast('Search name cannot be empty.', 'error');
      return;
    }
    try {
      await marketplaceApi.updateSavedSearch(id, {
        name: editName.trim(),
        frequency: editFrequency,
      });
      setEditingId(null);
      pushToast('Saved search updated.');
      await load();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update saved search.'), 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await marketplaceApi.deleteSavedSearch(deleteTarget._id);
      setSearches((prev) => prev.filter((s) => s._id !== deleteTarget._id));
      pushToast(`Deleted saved search "${deleteTarget.name}".`);
      setDeleteTarget(null);
    } catch (err) {
      pushToast(extractApiError(err, 'Could not delete saved search.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const buildBrowseLink = (item: SavedSearchItem) => {
    const params = new URLSearchParams();
    if (item.query) params.set('q', item.query);
    if (item.category && item.category !== 'ALL') params.set('category', item.category);
    if (item.city) params.set('city', item.city);
    if (item.maxPrice) params.set('maxPrice', String(item.maxPrice));
    return `/?${params.toString()}`;
  };

  return (
    <div className="space-y-6">
      <div className="customer-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Saved Searches & Smart Alerts</h1>
            <p className="text-xs text-slate-500">
              Automatically get notified whenever new listings match your preferred filters.
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
            {searches.length} saved
          </span>
        </div>

        <form onSubmit={handleCreate} className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Alert label (e.g. Budget Laptops)"
            required
            className="customer-input rounded-xl px-3.5 py-2.5 text-xs lg:col-span-2"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Keyword (optional)"
            className="customer-input rounded-xl px-3.5 py-2.5 text-xs"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="customer-input rounded-xl px-3 py-2.5 text-xs"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c === 'ALL' ? 'All Categories' : c}
              </option>
            ))}
          </select>
          <input
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="City (optional)"
            className="customer-input rounded-xl px-3.5 py-2.5 text-xs"
          />
          <input
            type="number"
            min={0}
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="Max ₹"
            className="customer-input rounded-xl px-3.5 py-2.5 text-xs"
          />
          <select
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as 'INSTANT' | 'DAILY' | 'WEEKLY')}
            className="customer-input rounded-xl px-3 py-2.5 text-xs"
          >
            <option value="INSTANT">Instant Alerts</option>
            <option value="DAILY">Daily Digest</option>
            <option value="WEEKLY">Weekly Digest</option>
          </select>
          <button
            type="submit"
            disabled={creating}
            className="customer-btn-primary inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold sm:col-span-2 lg:col-span-2 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            {creating ? 'Saving...' : 'Create Saved Search'}
          </button>
        </form>
      </div>

      {error && <ErrorRetryBanner message={error} onRetry={load} />}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="customer-card space-y-2 p-5">
              <SkeletonBlock theme="customer" className="h-5 w-48" />
              <SkeletonBlock theme="customer" className="h-4 w-80" />
            </div>
          ))}
        </div>
      ) : searches.length === 0 ? (
        <EmptyStateCard
          icon={Bookmark}
          title="No saved searches yet."
          subtitle="Save your search filters above so SWAYYSL notifies you the moment matching deals go live."
        />
      ) : (
        <div className="space-y-3">
          {searches.map((item) => {
            const isEditing = editingId === item._id;
            return (
              <div
                key={item._id}
                className="customer-card flex flex-wrap items-center justify-between gap-4 p-5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  {isEditing ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="customer-input rounded-lg px-3 py-1.5 text-xs"
                      />
                      <select
                        value={editFrequency}
                        onChange={(e) =>
                          setEditFrequency(e.target.value as 'INSTANT' | 'DAILY' | 'WEEKLY')
                        }
                        className="customer-input rounded-lg px-2.5 py-1.5 text-xs"
                      >
                        <option value="INSTANT">INSTANT</option>
                        <option value="DAILY">DAILY</option>
                        <option value="WEEKLY">WEEKLY</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(item._id)}
                        className="customer-btn-primary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                      >
                        <Check className="h-3.5 w-3.5" /> Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="customer-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                      >
                        <X className="h-3.5 w-3.5" /> Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-bold text-slate-900">{item.name}</h2>
                      <StatusBadge
                        label={item.alertsEnabled ? item.frequency : 'PAUSED'}
                        tone={item.alertsEnabled ? 'rose' : 'neutral'}
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span>Query: {item.query || 'Any'}</span>
                    <span>·</span>
                    <span>Category: {item.category || 'ALL'}</span>
                    {item.city && (
                      <>
                        <span>·</span>
                        <span>City: {item.city}</span>
                      </>
                    )}
                    {item.maxPrice ? (
                      <>
                        <span>·</span>
                        <span>Max ₹{item.maxPrice.toLocaleString('en-IN')}</span>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={buildBrowseLink(item)}
                    className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
                  >
                    <Search className="h-3.5 w-3.5" /> View Results
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleToggleAlert(item)}
                    title={item.alertsEnabled ? 'Pause alerts' : 'Enable alerts'}
                    className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
                  >
                    {item.alertsEnabled ? (
                      <>
                        <Bell className="h-3.5 w-3.5 text-rose-600" /> Active
                      </>
                    ) : (
                      <>
                        <BellOff className="h-3.5 w-3.5 text-slate-400" /> Paused
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(item._id);
                      setEditName(item.name);
                      setEditFrequency(item.frequency);
                    }}
                    title="Edit saved search"
                    className="customer-btn-secondary rounded-xl p-2 text-slate-600"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(item)}
                    title="Delete saved search"
                    className="rounded-xl border border-slate-200 p-2 text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Saved Search"
        description={`Delete saved search "${deleteTarget?.name || ''}"? You will stop receiving alerts for it.`}
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
