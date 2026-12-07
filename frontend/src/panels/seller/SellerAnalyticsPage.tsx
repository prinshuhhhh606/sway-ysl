import { useCallback, useEffect, useState } from 'react';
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
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  Heart,
  IndianRupee,
  MessageSquare,
  MousePointerClick,
  Percent,
  PhoneCall,
  Share2,
  Tag,
  TrendingUp,
  Users,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { triggerBlobDownload } from '../../utils/downloadBlob';
import type { AnalyticsData } from '../../types/seller.types';

const RANGES = [
  { key: '1d', label: 'Today' },
  { key: '7d', label: 'Daily (7D)' },
  { key: '30d', label: 'Daily (30D)' },
  { key: '90d', label: 'Weekly (90D)' },
  { key: '12m', label: 'Monthly (12M)' },
  { key: 'custom', label: 'Custom Dates' },
];

export function SellerAnalyticsPage() {
  const [range, setRange] = useState('30d');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await sellerApi.getAnalytics(
        range,
        range === 'custom' && startDate ? { startDate, endDate } : undefined
      );
      setData(res.data.data);
    } finally {
      setLoading(false);
    }
  }, [range, startDate, endDate]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const handleExport = async (format: 'csv' | 'xlsx') => {
    const res = await sellerApi.exportAnalyticsBlob({
      range,
      ...(range === 'custom' && startDate ? { startDate, endDate } : {}),
      format,
    });
    triggerBlobDownload(res.data, `swayysl-analytics.${format}`);
  };

  const k = data?.kpis;
  const kpiCards = [
    { label: 'Total Impressions', value: k?.totalImpressions ?? 0, icon: TrendingUp },
    { label: 'Listing Views', value: k?.totalListingViews ?? 0, icon: Eye },
    { label: 'Unique Visitors', value: k?.uniqueViews ?? 0, icon: Users },
    { label: 'Buyer Enquiries', value: k?.buyerEnquiries ?? 0, icon: MessageSquare },
    { label: 'Favourites', value: k?.favourites ?? 0, icon: Heart },
    { label: 'Share Clicks', value: k?.shareClicks ?? 0, icon: Share2 },
    { label: 'Contact Clicks', value: k?.contactClicks ?? 0, icon: PhoneCall },
    { label: 'Click-Through Rate', value: `${k?.clickThroughRate ?? 0}%`, icon: MousePointerClick },
    { label: 'Enquiry Conv. Rate', value: `${k?.enquiryConversionRate ?? 0}%`, icon: Percent },
    { label: 'Sold Listings', value: k?.soldListings ?? 0, icon: Tag },
    {
      label: 'Avg Selling Price',
      value: `₹${(k?.averageSellingPrice ?? 0).toLocaleString('en-IN')}`,
      icon: IndianRupee,
    },
    {
      label: 'Response Time / Rate',
      value: `${k?.averageResponseMinutes ?? 0}m · ${k?.sellerResponseRate ?? 100}%`,
      icon: Clock,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Business Intelligence &amp; Analytics</h2>
          <p className="text-sm text-slate-500">
            Real MongoDB metrics: conversion funnel, response rates, revenue &amp; custom reports.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> Excel
          </button>
        </div>
      </div>

      {/* Date Range Controls */}
      <div className="seller-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap gap-2">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                range === r.key
                  ? 'border-orange-500 bg-orange-500 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-orange-300'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        {range === 'custom' && (
          <div className="flex items-center gap-2 text-xs">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="seller-input rounded-lg px-2.5 py-1"
            />
            <span>to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="seller-input rounded-lg px-2.5 py-1"
            />
          </div>
        )}
      </div>

      {data?.comparison && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="seller-card p-4">
            <p className="text-xs font-semibold text-slate-500">Platform Revenue (Window)</p>
            <p className="mt-1 text-2xl font-extrabold text-emerald-700">
              ₹{(k?.platformRevenue ?? 0).toLocaleString('en-IN')}
            </p>
          </div>
          <div className="seller-card p-4">
            <p className="text-xs font-semibold text-slate-500">Views vs Previous Period</p>
            <p className="mt-1 text-2xl font-extrabold text-orange-600">
              {data.comparison.viewsChangePct >= 0 ? '+' : ''}
              {data.comparison.viewsChangePct}%
            </p>
          </div>
          <div className="seller-card p-4">
            <p className="text-xs font-semibold text-slate-500">Enquiries vs Previous Period</p>
            <p className="mt-1 text-2xl font-extrabold text-gray-900">
              {data.comparison.enquiriesChangePct >= 0 ? '+' : ''}
              {data.comparison.enquiriesChangePct}%
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="seller-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {card.label}
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-2 text-2xl font-extrabold text-gray-900">
                {loading ? '—' : card.value}
              </p>
            </div>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="seller-card p-6">
          <h3 className="text-base font-bold text-gray-900">Views, Visitors &amp; Enquiries</h3>
          <div className="mt-4 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.performanceSeries || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                <Tooltip />
                <Area type="monotone" dataKey="views" stroke="#f97316" fill="#ffedd5" name="Views" />
                <Area type="monotone" dataKey="uniqueViews" stroke="#1e293b" fill="#e2e8f0" name="Unique Visitors" />
                <Area type="monotone" dataKey="enquiries" stroke="#10b981" fill="#d1fae5" name="Enquiries" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="seller-card p-6">
          <h3 className="text-base font-bold text-gray-900">Sales Funnel &amp; Category Demand</h3>
          <div className="mt-4 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.salesFunnel || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="stage" tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill="#ea580c" radius={[8, 8, 0, 0]} name="Count" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="seller-card p-6">
        <h3 className="text-base font-bold text-gray-900">Listing-Wise Performance Breakdown</h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="pb-2.5">Listing</th>
                <th className="pb-2.5">Category</th>
                <th className="pb-2.5">Status</th>
                <th className="pb-2.5">Impressions</th>
                <th className="pb-2.5">Views</th>
                <th className="pb-2.5">Enquiries</th>
                <th className="pb-2.5">Shares</th>
                <th className="pb-2.5">CTR %</th>
                <th className="pb-2.5">Quality</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.bestPerformingListings || []).map((row) => (
                <tr key={row.id}>
                  <td className="py-3 font-bold text-gray-900">{row.title}</td>
                  <td className="py-3 text-slate-600">{row.category}</td>
                  <td className="py-3">
                    <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700">
                      {row.status}
                    </span>
                  </td>
                  <td className="py-3">{row.impressions ?? row.views}</td>
                  <td className="py-3">{row.views}</td>
                  <td className="py-3 font-semibold text-orange-600">{row.enquiries}</td>
                  <td className="py-3">{row.shareClicks ?? 0}</td>
                  <td className="py-3">{row.ctr}%</td>
                  <td className="py-3 font-semibold">{row.qualityScore ?? 0}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
