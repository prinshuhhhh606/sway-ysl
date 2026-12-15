import { useCallback, useEffect, useState } from 'react';
import { Eye, FileText, Lock, Scale, Search, Settings, Users, X } from 'lucide-react';
import { adminEnterpriseApi } from '../../api/adminEnterprise.api';
import { hasAdminPermission } from '../../utils/adminPermissions';
import type { CmsPageItem, PlatformReportItem } from '../../api/marketplace.api';
import type { User } from '../../types/auth.types';
import type { SupportTicketItem } from '../../types/seller.types';

export function AdminCustomersPanel({
  onNotify,
  permissions = [],
}: {
  onNotify: (msg: string, err?: boolean) => void;
  permissions?: string[];
}) {
  const [customers, setCustomers] = useState<Array<User & { listingsCount: number; purchasesCount: number }>>([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('ALL');
  const [detailModal, setDetailModal] = useState<Record<string, unknown> | null>(null);
  const [detailTab, setDetailTab] = useState('overview');

  const canViewCustomers = hasAdminPermission(permissions, 'MANAGE_USERS', 'READ_ONLY');

  const load = useCallback(async () => {
    if (!canViewCustomers) return;
    const res = await adminEnterpriseApi.getCustomers({ q, status }).catch(() => null);
    if (res?.data?.data?.customers) setCustomers(res.data.data.customers);
  }, [q, status, canViewCustomers]);

  useEffect(() => {
    load();
  }, [load]);

  const openDetails = async (userId: string) => {
    try {
      const res = await adminEnterpriseApi.getCustomerDetail(userId);
      setDetailModal(res.data.data);
      setDetailTab('overview');
    } catch {
      onNotify('Could not load customer details.', true);
    }
  };

  return (
    <div className="market-card space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif-display flex items-center gap-2 text-lg font-bold">
          <Users className="h-5 w-5 text-[var(--color-primary)]" /> Customer Directory ({customers.length})
        </h2>
        <div className="flex flex-wrap gap-2 text-xs">
          <div className="relative">
            <Search className="absolute top-2.5 left-3 h-3.5 w-3.5 text-[var(--color-text-subtle)]" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, email, city..."
              className="market-input rounded-xl py-1.5 pr-3 pl-8"
            />
          </div>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="market-input rounded-xl px-3 py-1.5 font-semibold">
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active Only</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--color-border)] text-[var(--color-text-muted)]">
            <tr>
              <th className="py-2 pr-3">Customer</th>
              <th className="py-2 pr-3">City</th>
              <th className="py-2 pr-3">Listings</th>
              <th className="py-2 pr-3">Orders</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {customers.map((c) => (
              <tr key={c.id} className="border-b border-[var(--color-border)]/70">
                <td className="py-2.5 pr-3">
                  <p className="font-bold">{c.name}</p>
                  <p className="text-[var(--color-text-muted)]">{c.email} {c.phone ? `· ${c.phone}` : ''}</p>
                </td>
                <td className="py-2.5 pr-3">{c.location?.city || 'India'}</td>
                <td className="py-2.5 pr-3">{c.listingsCount}</td>
                <td className="py-2.5 pr-3">{c.purchasesCount}</td>
                <td className="py-2.5 pr-3">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${c.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                    {c.isActive ? 'ACTIVE' : 'SUSPENDED'}
                  </span>
                </td>
                <td className="py-2.5">
                  <div className="flex gap-2">
                    <button type="button" onClick={() => openDetails(c.id)} className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold">
                      <Eye className="h-3 w-3" /> Details
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminEnterpriseApi.updateCustomer(c.id, { isActive: !c.isActive });
                          onNotify(`Customer ${c.name} ${!c.isActive ? 'reactivated' : 'suspended'}.`);
                          await load();
                        } catch {
                          onNotify('Could not update customer account status.', true);
                        }
                      }}
                      className={`rounded-full px-3 py-1 font-semibold text-white ${c.isActive ? 'bg-red-600' : 'bg-emerald-600'}`}
                    >
                      {c.isActive ? 'Suspend' : 'Reactivate'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {detailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="market-card flex max-h-[85vh] w-full max-w-2xl flex-col p-5 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
              <h3 className="text-base font-bold">
                {(detailModal.profile as User)?.name} · Customer Record
              </h3>
              <button type="button" onClick={() => setDetailModal(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="my-3 flex flex-wrap gap-1.5">
              {['overview', 'listings', 'purchases', 'reports', 'tickets', 'activityLogs'].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setDetailTab(t)}
                  className={`rounded-full px-3 py-1 font-semibold capitalize ${detailTab === t ? 'btn-primary' : 'btn-soft'}`}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-input)] p-4">
              <pre className="whitespace-pre-wrap font-sans">{JSON.stringify(detailModal[detailTab] || detailModal.profile, null, 2)}</pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AdminDisputesAndReportsPanel({
  tickets,
  onReload,
  onNotify,
  permissions = [],
}: {
  tickets: SupportTicketItem[];
  onReload: () => Promise<void>;
  onNotify: (msg: string, err?: boolean) => void;
  permissions?: string[];
}) {
  const [reports, setReports] = useState<PlatformReportItem[]>([]);
  const [flaggedChats, setFlaggedChats] = useState<Array<Record<string, unknown>>>([]);
  const [chatModal, setChatModal] = useState<{ conversation: Record<string, unknown>; messages: Array<{ _id: string; text: string; suspiciousReason?: string; createdAt: string }> } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const canViewReports = hasAdminPermission(permissions, 'MANAGE_REPORTS', 'READ_ONLY');
  const canInspectFlaggedChats = hasAdminPermission(permissions, 'MANAGE_REPORTS', 'MANAGE_SUPPORT');

  const loadSafety = useCallback(async () => {
    const [repR, chatR] = await Promise.all([
      canViewReports ? adminEnterpriseApi.getReports().catch(() => null) : Promise.resolve(null),
      canInspectFlaggedChats
        ? adminEnterpriseApi.getFlaggedConversations().catch(() => null)
        : Promise.resolve(null),
    ]);
    if (repR?.data?.data?.reports) setReports(repR.data.data.reports);
    if (chatR?.data?.data?.conversations) setFlaggedChats(chatR.data.data.conversations);
  }, [canViewReports, canInspectFlaggedChats]);

  useEffect(() => {
    loadSafety();
  }, [loadSafety]);

  const disputes = tickets.filter((t) => t.type === 'DISPUTE');

  return (
    <div className="space-y-6">
      <div className="market-card space-y-3 p-6">
        <h2 className="font-serif-display flex items-center gap-2 text-lg font-bold">
          <Scale className="h-5 w-5 text-[var(--color-primary)]" /> Buyer–Seller Dispute Resolution ({disputes.length})
        </h2>
        {disputes.length === 0 ? (
          <p className="text-xs text-[var(--color-text-muted)]">No open disputes right now.</p>
        ) : (
          disputes.map((d) => (
            <div key={d._id} className="space-y-2 rounded-xl border border-[var(--color-border)] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                <span>{d.ticketNumber} · {d.subject}</span>
                <span className="text-[var(--color-primary)]">{d.status}</span>
              </div>
              <p className="text-[var(--color-text-muted)]">{d.description}</p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={notes[d._id] || ''}
                  onChange={(e) => setNotes((p) => ({ ...p, [d._id]: e.target.value }))}
                  placeholder="Resolution note (logged to audit trail)"
                  className="market-input flex-1 rounded-lg px-2.5 py-1.5"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await adminEnterpriseApi.resolveDispute(d._id, {
                        status: 'RESOLVED',
                        disputeStatus: 'RESOLVED',
                        resolutionNote: notes[d._id] || 'Resolved by Dispute Admin',
                      });
                      onNotify(`Dispute ${d.ticketNumber} resolved.`);
                      await onReload();
                    } catch {
                      onNotify('Could not resolve dispute.', true);
                    }
                  }}
                  className="rounded-full bg-emerald-600 px-3.5 py-1.5 font-semibold text-white"
                >
                  Resolve Dispute
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await adminEnterpriseApi.resolveDispute(d._id, {
                        disputeStatus: 'ESCALATED',
                        status: 'IN_PROGRESS',
                        internalNotes: notes[d._id] || 'Escalated for review',
                      });
                      onNotify(`Dispute ${d.ticketNumber} escalated.`);
                      await onReload();
                    } catch {
                      onNotify('Could not escalate dispute.', true);
                    }
                  }}
                  className="rounded-full bg-amber-600 px-3.5 py-1.5 font-semibold text-white"
                >
                  Escalate
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="market-card space-y-3 p-6">
        <h2 className="font-serif-display text-lg font-bold">Unified Reports &amp; Complaints ({reports.length})</h2>
        {reports.length === 0 ? (
          <p className="text-xs text-[var(--color-text-muted)]">No customer/seller reports filed.</p>
        ) : (
          reports.map((r) => (
            <div key={r._id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] p-3.5 text-xs">
              <div className="max-w-xl">
                <p className="font-bold">{r.targetType} · {r.reportType} ({r.status})</p>
                <p className="text-[var(--color-text-muted)]">{r.description}</p>
              </div>
              <select
                value={r.status}
                onChange={async (e) => {
                  try {
                    await adminEnterpriseApi.updateReport(r._id, { status: e.target.value, resolutionNote: `Status set to ${e.target.value}` });
                    onNotify('Report status updated with audit log.');
                    await loadSafety();
                  } catch {
                    onNotify('Could not update report status.', true);
                  }
                }}
                className="market-input rounded-lg px-2.5 py-1.5 font-semibold"
              >
                <option value="NEW">NEW</option>
                <option value="UNDER_REVIEW">UNDER_REVIEW</option>
                <option value="ACTION_REQUIRED">ACTION_REQUIRED</option>
                <option value="RESOLVED">RESOLVED</option>
                <option value="DISMISSED">DISMISSED</option>
              </select>
            </div>
          ))
        )}
      </div>

      <div className="market-card space-y-3 p-6">
        <h2 className="font-serif-display flex items-center gap-2 text-lg font-bold">
          <Lock className="h-5 w-5 text-red-500" /> Audited Chat Moderation ({flaggedChats.length} Flagged)
        </h2>
        <p className="text-xs text-[var(--color-text-muted)]">
          Only flagged/reported conversations are accessible, and every inspection logs an immutable AuditLog entry.
        </p>
        {flaggedChats.map((c) => (
          <div key={String(c._id)} className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/40 p-3 text-xs">
            <span>{String(c.lastMessageText || 'Flagged conversation')}</span>
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await adminEnterpriseApi.inspectFlaggedConversation(String(c._id));
                  setChatModal(res.data.data);
                  onNotify('Loaded flagged chat messages (AuditLog recorded).');
                } catch {
                  onNotify('Could not inspect flagged conversation.', true);
                }
              }}
              className="btn-soft rounded-full px-3 py-1 font-semibold"
            >
              Inspect Flagged Thread
            </button>
          </div>
        ))}
      </div>

      {chatModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="market-card max-h-[80vh] w-full max-w-lg overflow-y-auto p-5 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-2">
              <h3 className="font-bold">Audited Flagged Conversation Transcript</h3>
              <button type="button" onClick={() => setChatModal(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="mt-3 space-y-2">
              {chatModal.messages.map((m) => (
                <div key={m._id} className="rounded-xl border border-[var(--color-border)] p-2.5">
                  <p>{m.text}</p>
                  {m.suspiciousReason && <p className="mt-1 font-bold text-red-600">Flag: {m.suspiciousReason}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AdminCmsAndSettingsPanel({
  onNotify,
  permissions = [],
}: {
  onNotify: (msg: string, err?: boolean) => void;
  permissions?: string[];
}) {
  const [pages, setPages] = useState<CmsPageItem[]>([]);
  const [selected, setSelected] = useState<CmsPageItem | null>(null);
  const [settings, setSettings] = useState<Record<string, unknown>>({});

  const canViewCms = hasAdminPermission(permissions, 'MANAGE_CMS', 'READ_ONLY');

  useEffect(() => {
    Promise.all([
      canViewCms ? adminEnterpriseApi.getCmsPages().catch(() => null) : Promise.resolve(null),
      adminEnterpriseApi.getSystemSettings().catch(() => null),
    ]).then(([cmsR, setR]) => {
      if (cmsR?.data?.data?.pages) {
        setPages(cmsR.data.data.pages);
        if (cmsR.data.data.pages[0]) setSelected(cmsR.data.data.pages[0]);
      }
      if (setR?.data?.data?.config) setSettings(setR.data.data.config);
    });
  }, [canViewCms]);

  const saveCms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    try {
      await adminEnterpriseApi.upsertCmsPage(selected.slug, selected);
      onNotify(`CMS page "${selected.slug}" published & saved.`);
    } catch {
      onNotify('Could not save CMS page.', true);
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminEnterpriseApi.updateSystemSettings({
        siteName: settings.siteName,
        contactEmail: settings.contactEmail,
        supportPhone: settings.supportPhone,
        defaultCity: settings.defaultCity,
        maintenanceMode: Boolean(settings.maintenanceMode),
        allowRegistrations: settings.allowRegistrations !== false,
        allowSellerOnboarding: settings.allowSellerOnboarding !== false,
        autoApproveListings: Boolean(settings.autoApproveListings),
        footerTagline: settings.footerTagline,
      });
      onNotify('System settings updated & logged.');
    } catch {
      onNotify('Could not update system settings.', true);
    }
  };

  return (
    <div className="space-y-6">
      {canViewCms && (
        <div className="market-card space-y-4 p-6">
          <h2 className="font-serif-display flex items-center gap-2 text-lg font-bold">
            <FileText className="h-5 w-5 text-[var(--color-primary)]" /> CMS Pages &amp; Guides Editor
          </h2>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {pages.map((p) => (
              <button
                key={p.slug}
                type="button"
                onClick={() => setSelected(p)}
                className={`rounded-full px-3 py-1 font-semibold ${selected?.slug === p.slug ? 'btn-primary' : 'btn-soft'}`}
              >
                {p.title}
              </button>
            ))}
          </div>
          {selected && (
            <form onSubmit={saveCms} className="space-y-3 text-xs">
              <input type="text" value={selected.title} onChange={(e) => setSelected({ ...selected, title: e.target.value })} className="market-input w-full rounded-xl px-3 py-2 font-bold" />
              <input type="text" value={selected.summary} onChange={(e) => setSelected({ ...selected, summary: e.target.value })} placeholder="Summary" className="market-input w-full rounded-xl px-3 py-2" />
              <textarea rows={5} value={selected.content} onChange={(e) => setSelected({ ...selected, content: e.target.value })} className="market-input w-full rounded-xl p-3" />
              <button type="submit" className="btn-primary rounded-full px-5 py-2 font-bold">Save CMS Content</button>
            </form>
          )}
        </div>
      )}

      <form onSubmit={saveSettings} className="market-card space-y-4 p-6 text-xs">
        <h2 className="font-serif-display flex items-center gap-2 text-lg font-bold">
          <Settings className="h-5 w-5 text-[var(--color-primary)]" /> System Settings
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <input type="text" value={String(settings.siteName || 'SWAYYSL')} onChange={(e) => setSettings({ ...settings, siteName: e.target.value })} placeholder="Website Name" className="market-input rounded-xl px-3 py-2" />
          <input type="text" value={String(settings.defaultCity || 'Indore')} onChange={(e) => setSettings({ ...settings, defaultCity: e.target.value })} placeholder="Default City" className="market-input rounded-xl px-3 py-2" />
          <input type="email" value={String(settings.contactEmail || '')} onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })} placeholder="Support Email" className="market-input rounded-xl px-3 py-2" />
          <input type="text" value={String(settings.supportPhone || '')} onChange={(e) => setSettings({ ...settings, supportPhone: e.target.value })} placeholder="Support Phone" className="market-input rounded-xl px-3 py-2" />
        </div>
        <textarea rows={2} value={String(settings.footerTagline || '')} onChange={(e) => setSettings({ ...settings, footerTagline: e.target.value })} placeholder="Footer tagline" className="market-input w-full rounded-xl px-3 py-2" />
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={Boolean(settings.maintenanceMode)} onChange={(e) => setSettings({ ...settings, maintenanceMode: e.target.checked })} />
            Maintenance Mode
          </label>
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={settings.allowRegistrations !== false} onChange={(e) => setSettings({ ...settings, allowRegistrations: e.target.checked })} />
            Allow Customer Registrations
          </label>
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={settings.allowSellerOnboarding !== false} onChange={(e) => setSettings({ ...settings, allowSellerOnboarding: e.target.checked })} />
            Allow Seller Onboarding
          </label>
        </div>
        <button type="submit" className="btn-primary rounded-full px-5 py-2 font-bold">Save System Settings</button>
      </form>
    </div>
  );
}
