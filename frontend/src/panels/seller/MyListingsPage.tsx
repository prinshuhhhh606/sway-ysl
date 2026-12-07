import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  History,
  Layers,
  MessageSquare,
  Package,
  PauseCircle,
  PlayCircle,
  PlusCircle,
  RefreshCw,
  Rocket,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { triggerBlobDownload } from '../../utils/downloadBlob';
import { CardListSkeleton } from '../../components/common/SkeletonLoader';
import type { CategoryItem, ListingItem, ListingVersionItem } from '../../types/seller.types';

const STATUS_TABS = [
  { key: 'ALL', label: 'All Listings' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'PENDING_APPROVAL', label: 'Pending Approval' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'DRAFT', label: 'Drafts' },
  { key: 'SOLD', label: 'Sold' },
  { key: 'EXPIRED', label: 'Expired' },
  { key: 'INACTIVE', label: 'Inactive' },
];

export function MyListingsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<ListingItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [duplicateGroups, setDuplicateGroups] = useState<
    Array<{ _id: string; count: number; listings: Array<{ _id: string; title: string }> }>
  >([]);

  const [activeTab, setActiveTab] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');

  // Bulk Selection & Operations
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState<'PAUSE' | 'SUBMIT' | 'DRAFT'>('PAUSE');
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkPriceMode, setBulkPriceMode] = useState('DECREASE_PERCENT');
  const [bulkPriceVal, setBulkPriceVal] = useState('10');
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  // Import / Version / Reserve / Detail modals
  const [showImportModal, setShowImportModal] = useState(false);
  const [importAction, setImportAction] = useState<'DRAFT' | 'PUBLISH'>('DRAFT');
  const [importing, setImporting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ListingItem | null>(null);
  const [detailTarget, setDetailTarget] = useState<ListingItem | null>(null);
  const [versionsTarget, setVersionsTarget] = useState<ListingItem | null>(null);
  const [versions, setVersions] = useState<ListingVersionItem[]>([]);

  const loadListings = useCallback(async () => {
    setLoading(true);
    try {
      const [res, dupRes] = await Promise.all([
        sellerApi.getMyListings({
          status: activeTab,
          category: categoryFilter,
          q: searchQuery.trim() || undefined,
          sort: sortBy,
        }),
        sellerApi.getDuplicateListings().catch(() => null),
      ]);
      setItems(res.data.data.items);
      setCounts(res.data.data.counts || {});
      if (dupRes?.data?.data?.groups) {
        setDuplicateGroups(dupRes.data.data.groups);
      }
      setSelectedIds([]);
    } finally {
      setLoading(false);
    }
  }, [activeTab, categoryFilter, searchQuery, sortBy]);

  useEffect(() => {
    sellerApi
      .getCategories()
      .then((res) => {
        const cats = res.data.data.categories || [];
        setCategories(cats);
        if (cats[0]) setBulkCategory(cats[0].name);
      })
      .catch(() => null);
  }, []);

  useEffect(() => {
    const t = setTimeout(loadListings, 200);
    return () => clearTimeout(t);
  }, [loadListings]);

  const handleAction = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      setFeedback(msg);
      await loadListings();
      setTimeout(() => setFeedback(''), 3500);
    } catch (err: unknown) {
      const e =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Action could not be completed.';
      setFeedback(e);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkExport = async (format: 'csv' | 'xlsx') => {
    const res = await sellerApi.exportListingsBlob({
      format,
      status: activeTab,
      category: categoryFilter,
    });
    triggerBlobDownload(res.data, `swayysl-listings.${format}`);
  };

  const handleSpreadsheetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('action', importAction);
      const res = await sellerApi.bulkImportListings(formData);
      const d = res.data.data;
      setFeedback(`Imported ${d.importedCount} listings (${d.failedCount} skipped).`);
      setShowImportModal(false);
      await loadListings();
    } catch {
      setFeedback('Bulk import failed. Verify CSV/XLSX columns.');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const openVersionsModal = async (item: ListingItem) => {
    setVersionsTarget(item);
    const res = await sellerApi.getListingVersions(item._id);
    setVersions(res.data.data.versions || []);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">My Listings &amp; Catalog</h2>
          <p className="text-sm text-slate-500">
            Bulk manage inventory, import/export CSV &amp; Excel, track versions, or reserve items.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleBulkExport('csv')}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => handleBulkExport('xlsx')}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> Excel
          </button>
          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
          >
            <Upload className="h-3.5 w-3.5 text-orange-600" /> Bulk Import
          </button>
          <Link
            to="/seller/post-ad"
            className="seller-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold"
          >
            <PlusCircle className="h-4 w-4" />
            <span>Post New Ad</span>
          </Link>
        </div>
      </div>

      {duplicateGroups.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <strong>Duplicate Listing Notice:</strong> Detected {duplicateGroups.length} group(s) of
            closely matching titles in the same city/category ({duplicateGroups[0].listings.map((l) => l.title).join(', ')}).
          </div>
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-2.5 text-sm font-medium text-orange-800">
          {feedback}
        </div>
      )}

      {/* Status Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {STATUS_TABS.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'border-orange-500 bg-orange-500 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-orange-300'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {counts[tab.key] ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Bulk Toolbar when rows selected */}
      {selectedIds.length > 0 && (
        <div className="seller-card space-y-3 border-orange-300 bg-orange-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-800">
              <Layers className="h-4 w-4" />
              {selectedIds.length} listing(s) selected for bulk operation
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-xs font-semibold text-slate-500 hover:text-gray-900"
            >
              Clear Selection
            </button>
          </div>

          <div className="grid gap-2 md:grid-cols-4">
            <div className="flex gap-1.5">
              <select
                value={bulkStatus}
                onChange={(e) => setBulkStatus(e.target.value as 'PAUSE' | 'SUBMIT' | 'DRAFT')}
                className="seller-input flex-1 rounded-xl px-2.5 py-1.5 text-xs"
              >
                <option value="PAUSE">Pause (Inactive)</option>
                <option value="SUBMIT">Submit Approval</option>
                <option value="DRAFT">Move to Draft</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  handleAction(
                    () =>
                      sellerApi.bulkUpdateListings({
                        listingIds: selectedIds,
                        operation: 'STATUS',
                        statusAction: bulkStatus,
                      }),
                    `Updated status for ${selectedIds.length} listings.`
                  )
                }
                className="seller-btn-secondary rounded-xl px-2.5 py-1.5 text-xs font-bold"
              >
                Apply
              </button>
            </div>

            <div className="flex gap-1.5">
              <select
                value={bulkCategory}
                onChange={(e) => setBulkCategory(e.target.value)}
                className="seller-input flex-1 rounded-xl px-2.5 py-1.5 text-xs"
              >
                {categories.map((c) => (
                  <option key={c._id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  handleAction(
                    () =>
                      sellerApi.bulkUpdateListings({
                        listingIds: selectedIds,
                        operation: 'CATEGORY',
                        category: bulkCategory,
                      }),
                    `Updated category for ${selectedIds.length} listings.`
                  )
                }
                className="seller-btn-secondary rounded-xl px-2.5 py-1.5 text-xs font-bold"
              >
                Move
              </button>
            </div>

            <div className="flex gap-1.5">
              <select
                value={bulkPriceMode}
                onChange={(e) => setBulkPriceMode(e.target.value)}
                className="seller-input rounded-xl px-2 py-1.5 text-xs"
              >
                <option value="DECREASE_PERCENT">- %</option>
                <option value="INCREASE_PERCENT">+ %</option>
                <option value="DECREASE_FLAT">- ₹</option>
                <option value="INCREASE_FLAT">+ ₹</option>
              </select>
              <input
                type="number"
                value={bulkPriceVal}
                onChange={(e) => setBulkPriceVal(e.target.value)}
                className="seller-input w-16 rounded-xl px-2 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() =>
                  handleAction(
                    () =>
                      sellerApi.bulkUpdateListings({
                        listingIds: selectedIds,
                        operation: 'PRICE_UPDATE',
                        priceMode: bulkPriceMode,
                        priceValue: Number(bulkPriceVal),
                      }),
                    `Bulk price updated for ${selectedIds.length} listings.`
                  )
                }
                className="seller-btn-secondary rounded-xl px-2.5 py-1.5 text-xs font-bold"
              >
                Price
              </button>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setConfirmBulkDelete(true)}
                className="inline-flex items-center gap-1 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" /> Bulk Delete ({selectedIds.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search, Category & Sort Controls */}
      <div className="seller-card flex flex-wrap items-center gap-3 p-4">
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-600">
          <input
            type="checkbox"
            checked={items.length > 0 && selectedIds.length === items.length}
            onChange={(e) =>
              setSelectedIds(e.target.checked ? items.map((i) => i._id) : [])
            }
            className="h-4 w-4 accent-orange-600"
          />
          <span>Select All</span>
        </label>

        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title, SKU, brand, city..."
            className="seller-input w-full rounded-xl py-2 pr-3.5 pl-10 text-sm"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="seller-input rounded-xl px-3.5 py-2 text-sm"
        >
          <option value="ALL">All Categories</option>
          {categories.map((c) => (
            <option key={c._id} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="seller-input rounded-xl px-3.5 py-2 text-sm"
        >
          <option value="newest">Sort: Newest First</option>
          <option value="oldest">Sort: Oldest First</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
          <option value="quality_desc">Quality Score: Highest</option>
        </select>
      </div>

      {/* Listings Grid */}
      {loading ? (
        <CardListSkeleton rows={5} theme="seller" />
      ) : items.length === 0 ? (
        <div className="seller-card p-10 text-center">
          <Package className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 text-base font-bold text-gray-900">No listings found</p>
          <p className="mt-1 text-xs text-slate-500">
            Try clearing filters or import / post a new product ad.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const cover = item.images?.find((i) => i.isCover) || item.images?.[0];
            const isSelected = selectedIds.includes(item._id);
            return (
              <div
                key={item._id}
                className={`seller-card flex flex-col gap-4 p-4 sm:flex-row sm:items-center ${
                  isSelected ? 'ring-2 ring-orange-400' : ''
                }`}
              >
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleSelect(item._id)}
                  aria-label={`Select ${item.title}`}
                  className="h-4 w-4 shrink-0 accent-orange-600"
                />

                <div className="h-28 w-full shrink-0 overflow-hidden rounded-xl bg-slate-100 sm:w-36">
                  {cover ? (
                    <img
                      src={resolveMediaUrl(cover.url)}
                      alt={item.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-slate-400">
                      <Package className="h-8 w-8" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-orange-700">
                      {item.status}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      {item.inventoryStatus || 'AVAILABLE'} ({item.inventoryQuantity ?? 1} qty)
                    </span>
                    {item.sku && (
                      <span className="text-[11px] font-mono text-slate-500">SKU: {item.sku}</span>
                    )}
                    {item.scheduledPublishAt && item.status === 'DRAFT' && (
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                        Scheduled: {new Date(item.scheduledPublishAt).toLocaleDateString()}
                      </span>
                    )}
                    {item.activePromotion?.planTitle && (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                        Boosted: {item.activePromotion.planTitle}
                      </span>
                    )}
                  </div>

                  <h3 className="truncate text-base font-bold text-gray-900">{item.title}</h3>
                  <p className="text-lg font-extrabold text-orange-600">
                    ₹{item.price.toLocaleString('en-IN')}
                  </p>

                  {item.status === 'REJECTED' && item.rejectionReason && (
                    <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
                      <strong>Rejection Reason:</strong> {item.rejectionReason}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Eye className="h-3.5 w-3.5 text-slate-400" /> {item.viewsCount} views
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3.5 w-3.5 text-slate-400" /> {item.enquiriesCount}{' '}
                      enquiries
                    </span>
                    <span>Quality: {item.qualityScore ?? 0}%</span>
                    <span>{item.location?.city}</span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 sm:max-w-[300px] sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setDetailTarget(item)}
                    className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <Eye className="h-3.5 w-3.5" /> Details
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/seller/edit-ad/${item._id}`)}
                    className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => openVersionsModal(item)}
                    className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <History className="h-3.5 w-3.5" /> Versions
                  </button>
                  {(item.status === 'DRAFT' || item.status === 'REJECTED') && (
                    <button
                      type="button"
                      onClick={() =>
                        handleAction(
                          () => sellerApi.updateListingStatus(item._id, 'SUBMIT'),
                          'Submitted for approval.'
                        )
                      }
                      className="seller-btn-primary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <Send className="h-3.5 w-3.5" /> Publish
                    </button>
                  )}
                  {item.status === 'ACTIVE' && (
                    <>
                      {item.inventoryStatus !== 'RESERVED' && (
                        <button
                          type="button"
                          onClick={() =>
                            handleAction(
                              () =>
                                sellerApi.reserveListingManually(item._id, {
                                  quantity: 1,
                                  expiresInHours: 48,
                                }),
                              'Listing reserved for 48 hours.'
                            )
                          }
                          className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                        >
                          <Bookmark className="h-3.5 w-3.5 text-amber-600" /> Reserve
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          handleAction(
                            () => sellerApi.updateListingStatus(item._id, 'PAUSE'),
                            'Listing paused.'
                          )
                        }
                        className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                      >
                        <PauseCircle className="h-3.5 w-3.5" /> Pause
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleAction(
                            () => sellerApi.markListingSold(item._id),
                            'Listing marked as sold!'
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Sold
                      </button>
                      <Link
                        to={`/seller/promotions?listing=${item._id}`}
                        className="seller-btn-primary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                      >
                        <Rocket className="h-3.5 w-3.5" /> Boost
                      </Link>
                    </>
                  )}
                  {item.status === 'INACTIVE' && (
                    <button
                      type="button"
                      onClick={() =>
                        handleAction(
                          () => sellerApi.updateListingStatus(item._id, 'RESUME'),
                          'Listing resumed.'
                        )
                      }
                      className="seller-btn-primary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <PlayCircle className="h-3.5 w-3.5" /> Resume
                    </button>
                  )}
                  {(item.status === 'EXPIRED' || item.status === 'ACTIVE') && (
                    <button
                      type="button"
                      onClick={() =>
                        handleAction(
                          () => sellerApi.updateListingStatus(item._id, 'RENEW'),
                          'Listing renewed for 30 days!'
                        )
                      }
                      className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Renew
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      handleAction(
                        () => sellerApi.duplicateListing(item._id),
                        'Listing duplicated as Draft.'
                      )
                    }
                    className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(item)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Bulk Delete Confirmation */}
      {confirmBulkDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="seller-card w-full max-w-md p-6">
            <h3 className="text-lg font-bold text-gray-900">
              Delete {selectedIds.length} Selected Listings?
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              This action permanently deletes the selected listings and version snapshots.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmBulkDelete(false)}
                className="seller-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const ids = [...selectedIds];
                  setConfirmBulkDelete(false);
                  handleAction(
                    () => sellerApi.bulkUpdateListings({ listingIds: ids, operation: 'DELETE' }),
                    `Deleted ${ids.length} listings.`
                  );
                }}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white"
              >
                Confirm Bulk Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk CSV / Excel Import Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="seller-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-gray-900">Bulk Import Listings (CSV / XLSX)</h3>
              <button type="button" onClick={() => setShowImportModal(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Columns: <code>title, category, brand, price, condition, city, state, pincode, sku, inventoryQuantity</code>
            </p>
            <div>
              <label className="block text-xs font-semibold text-gray-700">Initial Status</label>
              <select
                value={importAction}
                onChange={(e) => setImportAction(e.target.value as 'DRAFT' | 'PUBLISH')}
                className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="DRAFT">Save Imported Rows as Drafts</option>
                <option value="PUBLISH">Submit Imported Rows for Approval</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() =>
                  triggerBlobDownload(
                    'title,category,brand,price,condition,city,state,pincode,sku,inventoryQuantity\nSample iPhone 13 128GB,Mobiles & Tablets,Apple,34000,Like New,Indore,Madhya Pradesh,452010,SAM-01,1\n',
                    'swayysl-sample-import.csv',
                    'text/csv'
                  )
                }
                className="text-xs font-semibold text-orange-600 underline"
              >
                Download Sample CSV
              </button>
              <label className="seller-btn-primary cursor-pointer rounded-xl px-4 py-2 text-xs font-bold">
                {importing ? 'Importing...' : 'Choose CSV / XLSX File'}
                <input
                  type="file"
                  accept=".csv,.xlsx"
                  onChange={handleSpreadsheetUpload}
                  disabled={importing}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Version History Modal */}
      {versionsTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="seller-card max-h-[82vh] w-full max-w-xl overflow-y-auto p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-gray-900">
                Version History: {versionsTarget.title}
              </h3>
              <button type="button" onClick={() => setVersionsTarget(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              {versions.length === 0 ? (
                <p className="text-xs text-slate-500">No historical snapshots yet.</p>
              ) : (
                versions.map((v) => (
                  <div
                    key={v._id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-gray-900">
                        v{v.versionNumber} · {v.changeSummary}
                      </p>
                      <p className="text-slate-500">
                        Price: ₹{Number(v.snapshot.price || 0).toLocaleString('en-IN')} ·{' '}
                        {new Date(v.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const lid = versionsTarget._id;
                        setVersionsTarget(null);
                        handleAction(
                          () => sellerApi.restoreListingVersion(lid, v._id),
                          `Restored listing to version v${v.versionNumber}.`
                        );
                      }}
                      className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-bold"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Restore
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="seller-card w-full max-w-md p-6">
            <h3 className="text-lg font-bold text-gray-900">Delete Listing?</h3>
            <p className="mt-2 text-sm text-slate-600">
              Are you sure you want to permanently delete <strong>{deleteTarget.title}</strong>?
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="seller-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = deleteTarget._id;
                  setDeleteTarget(null);
                  handleAction(() => sellerApi.deleteListing(id), 'Listing deleted.');
                }}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
              >
                Delete Listing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Details Modal */}
      {detailTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="seller-card max-h-[85vh] w-full max-w-xl overflow-y-auto p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-gray-900">{detailTarget.title}</h3>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-sm text-slate-700">
              <p>
                <strong>Price:</strong> ₹{detailTarget.price.toLocaleString('en-IN')} ({detailTarget.priceType})
              </p>
              <p>
                <strong>Condition:</strong> {detailTarget.condition} · <strong>Category:</strong>{' '}
                {detailTarget.category} · <strong>SKU:</strong> {detailTarget.sku || 'N/A'}
              </p>
              <p>
                <strong>Location:</strong>{' '}
                {[
                  detailTarget.location?.area,
                  detailTarget.location?.city,
                  detailTarget.location?.state,
                  detailTarget.location?.pincode,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </p>
              <p className="whitespace-pre-line">{detailTarget.description}</p>
              <div className="grid grid-cols-4 gap-2 rounded-xl bg-slate-50 p-3 text-center text-xs">
                <div>
                  <p className="font-bold text-gray-900">{detailTarget.viewsCount}</p>
                  <p className="text-slate-500">Views</p>
                </div>
                <div>
                  <p className="font-bold text-gray-900">{detailTarget.enquiriesCount}</p>
                  <p className="text-slate-500">Enquiries</p>
                </div>
                <div>
                  <p className="font-bold text-gray-900">{detailTarget.favouritesCount}</p>
                  <p className="text-slate-500">Favourites</p>
                </div>
                <div>
                  <p className="font-bold text-orange-600">{detailTarget.qualityScore ?? 0}%</p>
                  <p className="text-slate-500">Quality</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
