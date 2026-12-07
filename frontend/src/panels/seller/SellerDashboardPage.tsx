import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  Heart,
  IndianRupee,
  MessageSquare,
  Package,
  PlusCircle,
  Rocket,
  ShoppingBag,
  Tag,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { DashboardSkeleton } from '../../components/common/SkeletonLoader';
import type { SellerDashboardResponse } from '../../types/seller.types';

export function SellerDashboardPage() {
  const [data, setData] = useState<SellerDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    sellerApi
      .getDashboard()
      .then((res) => setData(res.data.data))
      .catch(() => setError('Could not load Seller Dashboard data.'))
      .finally(() => setLoading(false));
  }, []);

  const summary = data?.summary;
  const summaryCards = [
    { label: 'Active Listings', value: summary?.totalActiveListings ?? 0, icon: CheckCircle2, tone: 'text-emerald-600 bg-emerald-50' },
    { label: 'Pending Approval', value: summary?.pendingApproval ?? 0, icon: Clock, tone: 'text-amber-600 bg-amber-50' },
    { label: 'Total Views', value: summary?.totalViews ?? 0, icon: Eye, tone: 'text-blue-600 bg-blue-50' },
    { label: 'Total Enquiries', value: summary?.totalEnquiries ?? 0, icon: MessageSquare, tone: 'text-orange-600 bg-orange-50' },
    { label: 'Total Favourites', value: summary?.totalFavourites ?? 0, icon: Heart, tone: 'text-rose-600 bg-rose-50' },
    { label: 'Sold Products', value: summary?.soldProducts ?? 0, icon: Tag, tone: 'text-violet-600 bg-violet-50' },
    {
      label: 'Platform Revenue',
      value: `₹${(summary?.totalRevenue ?? 0).toLocaleString('en-IN')}`,
      icon: IndianRupee,
      tone: 'text-orange-700 bg-orange-100',
    },
  ];

  const quickActions = [
    { label: 'Post New Ad', desc: 'Create a 6-step product listing', to: '/seller/post-ad', icon: PlusCircle, primary: true },
    { label: 'Manage Listings', desc: 'Edit, pause or mark sold', to: '/seller/listings', icon: Package },
    { label: 'View Messages', desc: 'Reply to live buyer enquiries', to: '/seller/messages', icon: MessageSquare },
    { label: 'View Orders', desc: 'Manage shipments & invoices', to: '/seller/orders', icon: ShoppingBag },
    { label: 'Promote Listing', desc: 'Boost visibility in search', to: '/seller/promotions', icon: Rocket },
  ];

  if (loading) {
    return <DashboardSkeleton theme="seller" />;
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Greeting & Quick Actions */}
      <div className="seller-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700">
              {data?.seller?.emailVerified ? 'Verified Email Seller' : 'Email Verification Pending'}
            </span>
            <h2 className="mt-2 text-2xl font-bold text-gray-900">
              Welcome back, {data?.seller?.name || 'Seller'}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Track listing performance, buyer enquiries, orders and revenue in real time.
            </p>
          </div>

          {!data?.seller?.emailVerified && (
            <Link
              to="/seller/settings"
              className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100"
            >
              Verify Email in Settings
            </Link>
          )}
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {quickActions.map((act) => {
            const Icon = act.icon;
            return (
              <Link
                key={act.to}
                to={act.to}
                className={`flex items-center gap-3 rounded-xl border p-3.5 transition ${
                  act.primary
                    ? 'border-orange-500 bg-orange-500 text-white shadow-sm hover:bg-orange-600'
                    : 'border-slate-200 bg-slate-50/80 text-gray-900 hover:border-orange-300 hover:bg-orange-50/50'
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    act.primary ? 'bg-white/20 text-white' : 'bg-white text-orange-600 shadow-2xs'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{act.label}</p>
                  <p className={`truncate text-[11px] ${act.primary ? 'text-orange-100' : 'text-slate-500'}`}>
                    {act.desc}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* 7 Summary KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="seller-card p-5 hover:-translate-y-0.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {card.label}
                </span>
                <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${card.tone}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-3xl font-extrabold text-gray-900">{card.value}</p>
            </div>
          );
        })}
      </div>

      {/* Monthly Views & Enquiries Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="seller-card p-6">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-gray-900">Monthly Views Chart</h3>
              <p className="text-xs text-slate-500">Buyer views across the last 6 months</p>
            </div>
            <Link to="/seller/analytics" className="text-xs font-semibold text-orange-600 hover:underline">
              Full Analytics
            </Link>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.monthlyCharts || []}>
                <defs>
                  <linearGradient id="viewsOrange" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f97316" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#f97316" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 12, fill: '#64748b' }} allowDecimals={false} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="views"
                  stroke="#ea580c"
                  strokeWidth={2.5}
                  fill="url(#viewsOrange)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="seller-card p-6">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-gray-900">Monthly Enquiry Chart</h3>
              <p className="text-xs text-slate-500">Direct buyer enquiries over 6 months</p>
            </div>
            <Link to="/seller/messages" className="text-xs font-semibold text-orange-600 hover:underline">
              Open Inbox
            </Link>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.monthlyCharts || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 12, fill: '#64748b' }} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="enquiries" fill="#f97316" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Listings, Recent Buyer Enquiries & Recent Orders */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="seller-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-bold text-gray-900">Recent Listings</h3>
            <Link to="/seller/listings" className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:underline">
              All <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="space-y-3">
            {!data?.recentListings?.length ? (
              <p className="py-6 text-center text-xs text-slate-500">No listings created yet.</p>
            ) : (
              data.recentListings.map((item) => {
                const cover = item.images?.find((i) => i.isCover) || item.images?.[0];
                return (
                  <Link
                    key={item._id}
                    to="/seller/listings"
                    className="flex items-center gap-3 rounded-xl border border-slate-100 p-2.5 hover:border-orange-200 hover:bg-orange-50/30"
                  >
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                      {cover ? (
                        <img src={resolveMediaUrl(cover.url)} alt={item.title} className="h-full w-full object-cover" />
                      ) : (
                        <Package className="m-auto mt-3 h-5 w-5 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-gray-900">{item.title}</p>
                      <p className="text-xs text-slate-500">
                        ₹{item.price.toLocaleString('en-IN')} · <span className="font-medium text-orange-600">{item.status}</span>
                      </p>
                    </div>
                  </Link>
                );
              })
            )}
          </div>
        </div>

        <div className="seller-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-bold text-gray-900">Recent Buyer Enquiries</h3>
            <Link to="/seller/messages" className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:underline">
              Inbox <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="space-y-3">
            {!data?.recentEnquiries?.length ? (
              <p className="py-6 text-center text-xs text-slate-500">No buyer enquiries yet.</p>
            ) : (
              data.recentEnquiries.map((conv) => (
                <Link
                  key={conv._id}
                  to={`/seller/messages?conversation=${conv._id}`}
                  className="block rounded-xl border border-slate-100 p-3 hover:border-orange-200 hover:bg-orange-50/30"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-gray-900">
                      {(conv as unknown as { buyerId?: { name?: string } }).buyerId?.name ||
                        conv.otherUser?.name ||
                        'Buyer'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(conv.lastMessageAt).toLocaleDateString('en-IN')}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-600">{conv.lastMessageText}</p>
                </Link>
              ))
            )}
          </div>
        </div>

        <div className="seller-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-bold text-gray-900">Recent Orders</h3>
            <Link to="/seller/orders" className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:underline">
              Orders <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="space-y-3">
            {!data?.recentOrders?.length ? (
              <p className="py-6 text-center text-xs text-slate-500">No checkout orders yet.</p>
            ) : (
              data.recentOrders.map((ord) => (
                <Link
                  key={ord._id}
                  to="/seller/orders"
                  className="block rounded-xl border border-slate-100 p-3 hover:border-orange-200 hover:bg-orange-50/30"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-gray-900">{ord.orderNumber}</span>
                    <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700">
                      {ord.status}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-600">
                    {ord.listingId?.title} · ₹{ord.totalAmount.toLocaleString('en-IN')}
                  </p>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Listing Performance Table */}
      <div className="seller-card p-6">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-gray-900">Listing Performance</h3>
            <p className="text-xs text-slate-500">Top listings ranked by buyer views and click-through rate</p>
          </div>
          <Link to="/seller/analytics" className="text-xs font-semibold text-orange-600 hover:underline">
            View Detailed Breakdown
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 pr-4">Listing</th>
                <th className="py-2.5 pr-4">Category</th>
                <th className="py-2.5 pr-4">Price</th>
                <th className="py-2.5 pr-4">Views</th>
                <th className="py-2.5 pr-4">Enquiries</th>
                <th className="py-2.5 pr-4">CTR</th>
                <th className="py-2.5">Status</th>
              </tr>
            </thead>
            <tbody>
              {!data?.listingPerformance?.length ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-xs text-slate-500">
                    Post your first ad to start tracking listing performance.
                  </td>
                </tr>
              ) : (
                data.listingPerformance.map((row) => (
                  <tr key={row.id} className="border-b border-slate-100">
                    <td className="py-3 pr-4 font-semibold text-gray-900">{row.title}</td>
                    <td className="py-3 pr-4 text-slate-600">{row.category}</td>
                    <td className="py-3 pr-4 font-medium text-gray-900">₹{row.price.toLocaleString('en-IN')}</td>
                    <td className="py-3 pr-4 text-slate-700">{row.views}</td>
                    <td className="py-3 pr-4 text-slate-700">{row.enquiries}</td>
                    <td className="py-3 pr-4 font-semibold text-orange-600">{row.ctr}%</td>
                    <td className="py-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                        {row.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
