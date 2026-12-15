import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  Download,
  FileSpreadsheet,
  Lock,
  MessageSquare,
  Plus,
  Repeat,
  Search,
  StickyNote,
  Users,
  X,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { triggerBlobDownload } from '../../utils/downloadBlob';
import { CardListSkeleton } from '../../components/common/SkeletonLoader';
import type { BuyerLeadItem, LeadPriority, LeadStatus } from '../../types/seller.types';

const STATUS_TABS: Array<{ key: string; label: string }> = [
  { key: 'ALL', label: 'All Leads' },
  { key: 'NEW', label: 'New' },
  { key: 'CONTACTED', label: 'Contacted' },
  { key: 'NEGOTIATING', label: 'Negotiating' },
  { key: 'CONVERTED', label: 'Converted' },
  { key: 'LOST', label: 'Lost' },
];

export function SellerLeadsPage() {
  const [leads, setLeads] = useState<BuyerLeadItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [repeatOnly, setRepeatOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');

  const [selectedLead, setSelectedLead] = useState<BuyerLeadItem | null>(null);
  const [noteInput, setNoteInput] = useState('');

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      const res = await sellerApi.getSellerLeads({
        status: statusFilter,
        priority: priorityFilter,
        repeatOnly: repeatOnly ? 'true' : undefined,
        q: searchQuery.trim() || undefined,
      });
      setLeads(res.data.data.leads || []);
      setCounts(res.data.data.counts || {});
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, repeatOnly, searchQuery]);

  useEffect(() => {
    const t = setTimeout(loadLeads, 200);
    return () => clearTimeout(t);
  }, [loadLeads]);

  const handleUpdateLead = async (
    leadId: string,
    payload: { status?: LeadStatus; priority?: LeadPriority; followUpAt?: string | null }
  ) => {
    await sellerApi.updateLead(leadId, payload);
    setFeedback('Lead updated.');
    await loadLeads();
    setTimeout(() => setFeedback(''), 2500);
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLead || !noteInput.trim()) return;
    const res = await sellerApi.addLeadNote(selectedLead._id, noteInput.trim());
    setSelectedLead(res.data.data.lead);
    setNoteInput('');
    await loadLeads();
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    const res = await sellerApi.exportLeadsBlob({ format, status: statusFilter });
    triggerBlobDownload(res.data, `swayysl-buyer-leads.${format}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Buyer Leads &amp; CRM</h2>
          <p className="text-sm text-slate-500">
            Manage interested buyers, follow-up reminders, repeat shoppers, and notes safely.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> Export Excel
          </button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-xs font-semibold text-orange-800">
          {feedback}
        </div>
      )}

      {/* Status Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {STATUS_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setStatusFilter(t.key)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
              statusFilter === t.key
                ? 'border-orange-500 bg-orange-500 text-white'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            <span>{t.label}</span>
            <span className="rounded-full bg-black/10 px-1.5 py-0.5 text-[10px]">
              {counts[t.key] ?? 0}
            </span>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="seller-card flex flex-wrap items-center gap-3 p-4">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search buyer name, listing title, or city..."
            className="seller-input w-full rounded-xl py-2 pr-3 pl-10 text-sm"
          />
        </div>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="seller-input rounded-xl px-3 py-2 text-xs font-semibold"
        >
          <option value="ALL">All Priorities</option>
          <option value="HIGH">High Priority</option>
          <option value="MEDIUM">Medium Priority</option>
          <option value="LOW">Low Priority</option>
        </select>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-gray-700">
          <input
            type="checkbox"
            checked={repeatOnly}
            onChange={(e) => setRepeatOnly(e.target.checked)}
            className="h-3.5 w-3.5 accent-orange-600"
          />
          <span>Repeat Buyers ({counts.REPEAT_BUYERS ?? 0})</span>
        </label>
      </div>

      {/* Leads List */}
      {loading ? (
        <CardListSkeleton rows={4} theme="seller" />
      ) : leads.length === 0 ? (
        <div className="seller-card p-10 text-center">
          <Users className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 text-sm font-bold text-gray-900">No buyer leads match your filter</p>
        </div>
      ) : (
        <div className="space-y-3">
          {leads.map((lead) => (
            <div key={lead._id} className="seller-card flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-gray-900">
                    {lead.buyerId?.name || 'Marketplace Buyer'}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                    Source: {lead.source}
                  </span>
                  {lead.isRepeatBuyer && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                      <Repeat className="h-3 w-3" /> Repeat Buyer
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                    <Lock className="h-3 w-3" />{' '}
                    {lead.contactConsentGranted ? 'Contact Consented' : 'Chat Privacy Protected'}
                  </span>
                </div>

                <p className="text-xs font-medium text-orange-600">
                  {lead.listingId?.title || 'Direct Storefront Enquiry'}
                  {lead.listingId?.price
                    ? ` · ₹${lead.listingId.price.toLocaleString('en-IN')}`
                    : ''}
                </p>

                <p className="text-xs text-slate-500">
                  {lead.buyerId?.location?.city || 'India'} · {lead.enquiryCount} enquiries ·{' '}
                  {lead.responseCount} replies · Last active:{' '}
                  {new Date(lead.lastContactAt).toLocaleDateString()}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={lead.status}
                  onChange={(e) => handleUpdateLead(lead._id, { status: e.target.value as LeadStatus })}
                  className="seller-input rounded-xl px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="NEW">NEW</option>
                  <option value="CONTACTED">CONTACTED</option>
                  <option value="NEGOTIATING">NEGOTIATING</option>
                  <option value="CONVERTED">CONVERTED</option>
                  <option value="LOST">LOST</option>
                </select>

                <select
                  value={lead.priority}
                  onChange={(e) =>
                    handleUpdateLead(lead._id, { priority: e.target.value as LeadPriority })
                  }
                  className="seller-input rounded-xl px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                </select>

                <label className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1 text-xs">
                  <Calendar className="h-3.5 w-3.5 text-orange-500" />
                  <input
                    type="date"
                    value={lead.followUpAt ? new Date(lead.followUpAt).toISOString().slice(0, 10) : ''}
                    onChange={(e) =>
                      handleUpdateLead(lead._id, {
                        followUpAt: e.target.value ? new Date(e.target.value).toISOString() : null,
                      })
                    }
                    className="bg-transparent text-xs outline-none"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setSelectedLead(lead)}
                  className="seller-btn-secondary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
                >
                  <StickyNote className="h-3.5 w-3.5" /> Notes ({lead.notes?.length || 0})
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Notes Drawer Modal */}
      {selectedLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="seller-card max-h-[85vh] w-full max-w-lg overflow-y-auto p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-gray-900">
                  Lead Notes: {selectedLead.buyerId?.name}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedLead.listingId?.title || 'Direct Store Enquiry'}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedLead(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              {(selectedLead.notes || []).length === 0 ? (
                <p className="text-xs text-slate-400">No internal seller notes yet.</p>
              ) : (
                selectedLead.notes.map((n) => (
                  <div key={n._id} className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                    <p>{n.text}</p>
                    <p className="mt-1 text-[10px] text-slate-400">
                      {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAddNote} className="mt-4 flex gap-2">
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Add follow-up note..."
                className="seller-input flex-1 rounded-xl px-3.5 py-2 text-xs"
              />
              <button
                type="submit"
                className="seller-btn-primary inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-bold"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </form>

            {selectedLead.conversationId?._id && (
              <div className="mt-4 border-t border-slate-100 pt-3 text-right">
                <Link
                  to={`/seller/messages?conversation=${selectedLead.conversationId._id}`}
                  className="inline-flex items-center gap-1 text-xs font-bold text-orange-600"
                >
                  <MessageSquare className="h-3.5 w-3.5" /> Open Buyer Chat
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
