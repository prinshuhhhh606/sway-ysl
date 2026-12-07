import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Area,
  AreaChart,
} from 'recharts';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  Scale,
  ShieldAlert,
  ShoppingBag,
  Store,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { triggerBlobDownload } from '../../utils/downloadBlob';
import { adminEnterpriseApi, type EnterpriseOverviewData } from '../../api/adminEnterprise.api';

interface AdminOverviewProps {
  data: EnterpriseOverviewData | null;
  loading: boolean;
  range: string;
  setRange: (r: string) => void;
  customFrom: string;
  setCustomFrom: (s: string) => void;
  customTo: string;
  setCustomTo: (s: string) => void;
}

export function AdminOverviewSection({
  data,
  loading,
  range,
  setRange,
  customFrom,
  setCustomFrom,
  customTo,
  setCustomTo,
}: AdminOverviewProps) {
  const s = data?.stats || {};

  const kpis = [
    { label: 'Total Customers', value: s.totalCustomers ?? 0, icon: Users },
    { label: 'Total Sellers', value: `${s.verifiedSellers ?? 0} verified / ${s.totalSellers ?? 0}`, icon: Store },
    { label: 'Pending Seller KYC', value: s.pendingSellers ?? 0, icon: ShieldAlert },
    { label: 'Active Listings', value: `${s.activeListings ?? 0} / ${s.totalProducts ?? 0}`, icon: FileCheck2 },
    { label: 'Pending Approvals', value: s.pendingApprovals ?? 0, icon: AlertTriangle },
    { label: 'Sold Products', value: s.soldProducts ?? 0, icon: CheckCircle2 },
    { label: 'Total Orders', value: s.totalOrders ?? 0, icon: ShoppingBag },
    { label: 'Gross Volume (GMV)', value: `₹${(s.gmv ?? 0).toLocaleString('en-IN')}`, icon: TrendingUp },
    { label: 'Net Platform Revenue', value: `₹${(s.platformRevenue ?? 0).toLocaleString('en-IN')}`, icon: Wallet },
    { label: 'Open Disputes & Tickets', value: `${s.openDisputes ?? 0} disp · ${s.openTickets ?? 0} tkt`, icon: Scale },
  ];

  const handleExport = async (format: 'csv' | 'xlsx') => {
    const res = await adminEnterpriseApi.exportAnalyticsBlob({
      range,
      from: customFrom,
      to: customTo,
      format,
    });
    triggerBlobDownload(res.data as Blob, `swayysl-admin-report.${format}`);
  };

  return (
    <div className="space-y-6">
      <div className="market-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(
            [
              ['today', 'Today'],
              ['7d', 'Last 7d'],
              ['30d', 'Last 30d'],
              ['90d', 'Last 90d'],
              ['1y', 'This Year'],
              ['custom', 'Custom'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setRange(k)}
              className={`rounded-full px-3.5 py-1.5 font-semibold ${range === k ? 'btn-primary' : 'btn-soft'}`}
            >
              {label}
            </button>
          ))}
          {range === 'custom' && (
            <div className="flex items-center gap-2">
              <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="market-input rounded-lg px-2 py-1 text-xs" />
              <span>to</span>
              <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="market-input rounded-lg px-2 py-1 text-xs" />
            </div>
          )}
        </div>

        <div className="flex gap-2 text-xs">
          <button type="button" onClick={() => handleExport('csv')} className="btn-soft inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 font-semibold">
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button type="button" onClick={() => handleExport('xlsx')} className="btn-primary inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 font-semibold">
            <Download className="h-3.5 w-3.5" /> Excel
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="market-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--color-text-muted)]">{k.label}</span>
                <Icon className="h-4 w-4 text-[var(--color-primary)]" />
              </div>
              <p className="mt-2 text-xl font-bold">{loading ? '—' : k.value}</p>
            </div>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="market-card p-5">
          <h3 className="font-serif-display mb-4 text-base font-bold">Orders, Listings &amp; GMV Trend</h3>
          <div className="h-64 w-full text-xs">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.charts.dailyTrend || []}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="date" />
                <YAxis />
                <Tooltip />
                <Area type="monotone" dataKey="listings" stroke="#e91e63" fill="#e91e63" fillOpacity={0.18} name="New Listings" />
                <Area type="monotone" dataKey="orders" stroke="#10b981" fill="#10b981" fillOpacity={0.18} name="Orders" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="market-card p-5">
          <h3 className="font-serif-display mb-4 text-base font-bold">Category Popularity (Active Listings)</h3>
          <div className="h-64 w-full text-xs">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.charts.categoryPopularity || []}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="category" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="count" fill="#f97316" radius={[6, 6, 0, 0]} name="Listings" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="market-card space-y-2 p-5 text-xs">
          <h3 className="font-bold">Top Performing Sellers</h3>
          {(data?.highlights.topSellers || []).map((sel) => (
            <div key={sel._id} className="flex items-center justify-between rounded-xl border border-[var(--color-border)] p-2.5">
              <span>{sel.displayName} ({sel.city || 'India'})</span>
              <span className="font-bold text-amber-600">{sel.ratingAverage ? `${sel.ratingAverage.toFixed(1)}★` : 'New'}</span>
            </div>
          ))}
        </div>

        <div className="market-card space-y-2 p-5 text-xs">
          <h3 className="font-bold">Most Viewed Listings</h3>
          {(data?.highlights.mostViewedProducts || []).map((p) => (
            <div key={p._id} className="flex items-center justify-between rounded-xl border border-[var(--color-border)] p-2.5">
              <span className="truncate pr-2">{p.title}</span>
              <span className="shrink-0 font-bold text-[var(--color-primary)]">{p.viewsCount} views</span>
            </div>
          ))}
        </div>

        <div className="market-card space-y-2 p-5 text-xs">
          <h3 className="font-bold">Search Trends &amp; Recent Submissions</h3>
          <div className="flex flex-wrap gap-1.5">
            {(data?.highlights.topSearchTerms || []).map((t) => (
              <span key={t.term} className="rounded-full bg-[var(--color-surface-soft)] px-2.5 py-1 font-semibold">
                {t.term} ({t.count})
              </span>
            ))}
          </div>
          <div className="space-y-1.5 pt-2">
            {(data?.highlights.recentListings || []).slice(0, 3).map((rl) => (
              <p key={rl._id} className="truncate text-[var(--color-text-muted)]">
                • {rl.title} ({rl.status})
              </p>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
