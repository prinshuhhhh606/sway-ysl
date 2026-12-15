import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Download,
  FileSpreadsheet,
  KeyRound,
  Package,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { triggerBlobDownload } from '../../utils/downloadBlob';
import type {
  ListingItem,
  SellerInvitationItem,
  SellerStaffItem,
  StaffRole,
} from '../../types/seller.types';

const ROLES: StaffRole[] = ['MANAGER', 'LISTING_MANAGER', 'SUPPORT_AGENT', 'ANALYST'];

export function SellerTeamPage() {
  const [tab, setTab] = useState<'team' | 'inventory' | 'reports'>('team');
  const [staff, setStaff] = useState<SellerStaffItem[]>([]);
  const [invitations, setInvitations] = useState<SellerInvitationItem[]>([]);
  const [allPermissions, setAllPermissions] = useState<string[]>([]);
  const [inventoryData, setInventoryData] = useState<{
    businessProfile: Record<string, unknown>;
    branches: Array<Record<string, unknown>>;
    inventoryItems: ListingItem[];
    lowStockItems: ListingItem[];
  } | null>(null);

  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<StaffRole>('SUPPORT_AGENT');
  const [inviteBranch, setInviteBranch] = useState('All Branches');
  const [devInviteToken, setDevInviteToken] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [stRes, invRes] = await Promise.all([
        sellerApi.getStaffTeam().catch(() => null),
        sellerApi.getBusinessInventory().catch(() => null),
      ]);
      if (stRes?.data?.data) {
        setStaff(stRes.data.data.staff || []);
        setInvitations(stRes.data.data.invitations || []);
        setAllPermissions(stRes.data.data.allPermissions || []);
      }
      if (invRes?.data?.data) {
        setInventoryData(invRes.data.data);
      }
      if (!stRes && !invRes) {
        setError('Team or branch inventory access requires Owner or Manager permission.');
      }
    } catch {
      setError('Could not load team & business inventory.');
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      const res = await sellerApi.inviteStaff({
        name: inviteName,
        email: inviteEmail,
        role: inviteRole,
        assignedBranch: inviteBranch,
      });
      setInviteName('');
      setInviteEmail('');
      if (res.data.data.devInviteToken) {
        setDevInviteToken(res.data.data.devInviteToken);
      }
      setFeedback('Staff invitation created and sent!');
      await loadData();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not send invitation.'
      );
    }
  };

  const toggleStaffPermission = async (member: SellerStaffItem, perm: string) => {
    setError('');
    try {
      const next = member.permissions.includes(perm)
        ? member.permissions.filter((p) => p !== perm)
        : [...member.permissions, perm];
      await sellerApi.updateStaffPermissions(member._id, { permissions: next });
      setFeedback(`Updated permissions for ${member.name}.`);
      await loadData();
    } catch {
      setError('Could not update staff member permissions.');
    }
  };

  const handleReportDownload = async (
    type: 'sales' | 'tax' | 'inventory' | 'accounting',
    format: 'csv' | 'xlsx'
  ) => {
    setError('');
    try {
      const res = await sellerApi.exportBusinessReportBlob({ type, format });
      triggerBlobDownload(res.data, `swayysl-${type}-report.${format}`);
    } catch {
      setError(`Could not export ${type} report.`);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Team, Branches &amp; Business Operations</h2>
        <p className="text-sm text-slate-500">
          Invite staff with strict role-based permissions, monitor branch inventory &amp; SKUs, and
          export GST/accounting reports.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          {feedback}
        </div>
      )}
      {devInviteToken && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-xs text-orange-900">
          <strong>Development Invite Link Token:</strong> <code>{devInviteToken}</code> — share with
          the invited user to visit <code>/seller/accept-invite?token={devInviteToken}</code>.
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['team', 'Staff & Permissions', Users],
            ['inventory', 'Branch Inventory & SKU', Package],
            ['reports', 'Sales, Tax & Accounting', Building2],
          ] as const
        ).map(([k, label, Icon]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-bold ${
              tab === k
                ? 'border-orange-500 bg-orange-500 text-white'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>

      {tab === 'team' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleInvite} className="seller-card space-y-4 p-6 lg:col-span-4">
            <h3 className="inline-flex items-center gap-2 text-base font-bold text-gray-900">
              <UserPlus className="h-4 w-4 text-orange-500" /> Invite Staff Member
            </h3>
            <input
              type="text"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              required
              placeholder="Staff Full Name"
              className="seller-input w-full rounded-xl px-3.5 py-2 text-sm"
            />
            <input
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              required
              placeholder="staff@company.com"
              className="seller-input w-full rounded-xl px-3.5 py-2 text-sm"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as StaffRole)}
              className="seller-input w-full rounded-xl px-3.5 py-2 text-xs font-semibold"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={inviteBranch}
              onChange={(e) => setInviteBranch(e.target.value)}
              placeholder="Assigned Branch"
              className="seller-input w-full rounded-xl px-3.5 py-2 text-xs"
            />
            <button type="submit" className="seller-btn-primary w-full rounded-xl py-2.5 text-xs font-bold">
              Send Team Invite
            </button>
          </form>

          <div className="space-y-4 lg:col-span-8">
            <div className="seller-card space-y-3 p-6">
              <h3 className="text-base font-bold text-gray-900">Active Staff Members</h3>
              {staff.length === 0 ? (
                <p className="text-xs text-slate-500">No active staff members added yet.</p>
              ) : (
                staff.map((m) => (
                  <div key={m._id} className="space-y-3 rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-gray-900">
                          {m.name} · <span className="text-orange-600">{m.role}</span>
                        </p>
                        <p className="text-xs text-slate-500">
                          {m.email} · Branch: {m.assignedBranch} · Status: {m.status}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          sellerApi
                            .removeStaff(m._id)
                            .then(() => {
                              setFeedback(`Removed ${m.name} from staff team.`);
                              return loadData();
                            })
                            .catch(() => setError('Could not remove staff member.'))
                        }
                        className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {allPermissions.map((perm) => {
                        const granted = m.permissions.includes(perm);
                        return (
                          <button
                            key={perm}
                            type="button"
                            onClick={() => toggleStaffPermission(m, perm)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold ${
                              granted
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-white text-slate-400'
                            }`}
                          >
                            <KeyRound className="h-2.5 w-2.5" /> {perm.replace('MANAGE_', '').replace('VIEW_', '')}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {invitations.length > 0 && (
              <div className="seller-card space-y-2 p-5">
                <h4 className="text-sm font-bold text-gray-900">Recent Invitations</h4>
                {invitations.map((inv) => (
                  <div key={inv._id} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                    <span>
                      <strong>{inv.name}</strong> ({inv.email}) · {inv.role}
                    </span>
                    <span className="font-bold text-orange-600">{inv.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'inventory' && inventoryData && (
        <div className="space-y-6">
          {(inventoryData.lowStockItems || []).length > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                <strong>Low Stock Alert:</strong> {inventoryData.lowStockItems.length} active item(s) are
                at or below threshold ({inventoryData.lowStockItems.map((l) => l.title).join(', ')}).
              </span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            {inventoryData.branches.map((b, i) => (
              <div key={i} className="seller-card p-5">
                <p className="text-xs font-bold uppercase text-orange-600">Branch</p>
                <h4 className="mt-1 text-base font-bold text-gray-900">
                  {String(b.branchName || 'Main Store')}
                </h4>
                <p className="mt-2 text-xs text-slate-500">
                  Listings: <strong>{Number(b.listingCount || 0)}</strong> · Units:{' '}
                  <strong>{Number(b.totalUnits || 0)}</strong> · Low Stock:{' '}
                  <strong>{Number(b.lowStockCount || 0)}</strong>
                </p>
              </div>
            ))}
          </div>

          <div className="seller-card overflow-x-auto p-5">
            <h3 className="mb-3 text-base font-bold text-gray-900">SKU &amp; Stock Ledger</h3>
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2">SKU</th>
                  <th className="py-2">Product</th>
                  <th className="py-2">Branch</th>
                  <th className="py-2">Qty</th>
                  <th className="py-2">Reserved</th>
                  <th className="py-2">Inventory Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {inventoryData.inventoryItems.map((l) => (
                  <tr key={l._id}>
                    <td className="py-2.5 font-mono text-slate-600">{l.sku || '—'}</td>
                    <td className="py-2.5 font-bold text-gray-900">{l.title}</td>
                    <td className="py-2.5">{l.branchName || 'Main Store'}</td>
                    <td className="py-2.5 font-bold">{l.inventoryQuantity ?? 1}</td>
                    <td className="py-2.5">{l.reservedQuantity ?? 0}</td>
                    <td className="py-2.5">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-bold">
                        {l.inventoryStatus || 'AVAILABLE'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'reports' && (
        <div className="grid gap-4 md:grid-cols-2">
          {(
            [
              ['sales', 'Sales & Settlement Report', 'Orders, gross revenue, platform fees & net payout.'],
              ['tax', 'GST & Tax Summary Report', 'Taxable invoice breakdown and estimated GST lines.'],
              ['inventory', 'Multi-Branch Inventory Report', 'SKU stock levels, reserved holds & low-stock alerts.'],
              ['accounting', 'General Accounting Export', 'Structured financial rows ready for Tally/Zoho Books.'],
            ] as const
          ).map(([type, title, desc]) => (
            <div key={type} className="seller-card flex flex-col justify-between gap-4 p-5">
              <div>
                <h4 className="text-base font-bold text-gray-900">{title}</h4>
                <p className="mt-1 text-xs text-slate-500">{desc}</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleReportDownload(type, 'csv')}
                  className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
                >
                  <Download className="h-3.5 w-3.5" /> CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleReportDownload(type, 'xlsx')}
                  className="seller-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Excel (.xlsx)
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
