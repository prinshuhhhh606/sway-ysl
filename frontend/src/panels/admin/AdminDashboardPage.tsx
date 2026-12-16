import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  BadgeCheck,
  BellRing,
  CheckCircle2,
  Eye,
  MessageSquare,
  Plus,
  Sparkles,
  Store,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { apiClient, getAccessToken } from '../../api/axiosInstance';
import { sellerApi } from '../../api/seller.api';
import { deliveryApi } from '../../api/delivery.api';
import { adminEnterpriseApi, type EnterpriseOverviewData } from '../../api/adminEnterprise.api';
import { getSocketBaseUrl } from '../../utils/mediaUrl';
import {
  ADMIN_NAV_ITEMS,
  canAccessAdminSection,
  hasAdminPermission,
  type AdminRoleContext,
} from '../../utils/adminPermissions';
import { DashboardSkeleton } from '../../components/common/SkeletonLoader';
import { AdminOverviewSection } from './AdminOverviewSection';
import { AdminDeliverySection } from './AdminDeliverySection';
import {
  AdminCmsAndSettingsPanel,
  AdminCustomersPanel,
  AdminDisputesAndReportsPanel,
} from './AdminGovernanceSection';
import type {
  CategoryItem,
  ListingItem,
  OrderItem,
  PaymentRecordItem,
  PromotionPlanItem,
  SellerApplicationItem,
  SellerReviewItem,
  SupportMessageItem,
  SupportTicketItem,
  TransactionItem,
} from '../../types/seller.types';

interface AdminSellerRecord {
  _id: string;
  userId:
    | {
        _id: string;
        name?: string;
        email?: string;
        roles?: string[];
        sellerStatus?: string;
      }
    | string;
  displayName?: string;
  storeName?: string;
  businessName?: string;
  businessPhone?: string;
  phone?: string;
  businessType?: string;
  businessAddress?: {
    line1?: string;
    city?: string;
    state?: string;
    pincode?: string;
  };
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  submittedAt?: string;
  createdAt?: string;
  businessDocuments?: Array<{ documentType: string; documentLast4?: string; status?: string }>;
  gstNumber?: string;
  kycStatus?: string;
  verificationStatus?: string;
  approvalStatus?: string;
  rejectionReason?: string;
  isVerifiedSeller?: boolean;
  businessVerified?: boolean;
  riskScore?: number;
  suspensionStatus?: 'ACTIVE' | 'SUSPENDED';
  verification?: {
    kycStatus?: string;
    kycDocumentType?: string;
    kycDocumentNumber?: string;
    kycDocumentPath?: string;
    appealStatus?: string;
    appealReason?: string;
  } | null;
  store?: { username?: string; storeName?: string; isFeaturedStore?: boolean; followersCount?: number } | null;
  application?: SellerApplicationItem | null;
}

export function AdminDashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('section') || 'overview';
  const roleMeta = useOutletContext<AdminRoleContext | undefined>();
  const permissionsLoaded = roleMeta?.permissionsLoaded ?? true;
  const permissions = roleMeta?.permissions ?? [];
  const permissionsKey = permissions.join(',');
  const canAccessCurrentSection =
    permissionsLoaded && canAccessAdminSection(permissions, activeTab);
  const visibleMobileSections = ADMIN_NAV_ITEMS.filter((item) => {
    if (!permissionsLoaded) return item.requiredPerms.length === 0;
    return hasAdminPermission(permissions, ...item.requiredPerms);
  });

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [liveAlert, setLiveAlert] = useState('');
  const [pendingRidersCount, setPendingRidersCount] = useState(0);

  // Overview analytics & range
  const [overview, setOverview] = useState<EnterpriseOverviewData | null>(null);
  const [range, setRange] = useState('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  // Listings Moderation
  const [listings, setListings] = useState<ListingItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('PENDING_APPROVAL');
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  // Sellers
  const [sellers, setSellers] = useState<AdminSellerRecord[]>([]);
  const [sellerStatusFilter, setSellerStatusFilter] = useState('ALL');
  const [sellerSearchQuery, setSellerSearchQuery] = useState('');
  const [sellerFromDate, setSellerFromDate] = useState('');
  const [sellerToDate, setSellerToDate] = useState('');
  const [kycReasons, setKycReasons] = useState<Record<string, string>>({});
  const [suspendReasons, setSuspendReasons] = useState<Record<string, string>>({});
  const [kycPreview, setKycPreview] = useState<{ url: string; mime: string; label: string } | null>(null);

  // Categories & Config
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [newCatName, setNewCatName] = useState('');
  const [catEdits, setCatEdits] = useState<Record<string, { name: string; subcategories: string; policyNote: string; isActive: boolean }>>({});
  const [platformConfig, setPlatformConfig] = useState({
    commissionRate: 0.05,
    prohibitedKeywordsText: '',
    autoModerationEnabled: true,
    aiDailyLimitPerSeller: 25,
  });

  // Plans & Marketing oversight
  const [plans, setPlans] = useState<PromotionPlanItem[]>([]);
  const [marketingOversight, setMarketingOversight] = useState<{
    coupons: Array<Record<string, unknown>>;
    promotions: Array<Record<string, unknown>>;
  }>({ coupons: [], promotions: [] });

  // Finance
  const [finance, setFinance] = useState<{
    transactions: TransactionItem[];
    pendingPayouts: TransactionItem[];
    orders: Array<OrderItem & { sellerId?: { name?: string } }>;
    payments: PaymentRecordItem[];
    paymentSummary: {
      totalSuccessfulPayments: number;
      pendingPayments: number;
      failedPayments: number;
      refundedPayments: number;
      totalTransactionAmount: number;
    };
  }>({
    transactions: [],
    pendingPayouts: [],
    orders: [],
    payments: [],
    paymentSummary: {
      totalSuccessfulPayments: 0,
      pendingPayments: 0,
      failedPayments: 0,
      refundedPayments: 0,
      totalTransactionAmount: 0,
    },
  });
  const [refundReasons, setRefundReasons] = useState<Record<string, string>>({});
  const [refundAmounts, setRefundAmounts] = useState<Record<string, string>>({});

  // Monitoring & Broadcast
  const [monitoring, setMonitoring] = useState<Record<string, unknown>>({});
  const [broadcast, setBroadcast] = useState({ title: '', body: '', link: '/seller/notifications' });

  // Tickets
  const [tickets, setTickets] = useState<Array<SupportTicketItem & { userId?: { name?: string; email?: string } }>>([]);
  const [activeTicket, setActiveTicket] = useState<SupportTicketItem | null>(null);
  const [ticketThread, setTicketThread] = useState<SupportMessageItem[]>([]);
  const [ticketReply, setTicketReply] = useState('');

  const notify = (msg: string, isError = false) => {
    if (isError) {
      setErrorMsg(msg);
      setFeedback('');
    } else {
      setFeedback(msg);
      setErrorMsg('');
    }
  };

  const runAdminAction = async (fn: () => Promise<void>, successMessage: string, fallbackError = 'Admin action could not be completed.') => {
    try {
      await fn();
      if (successMessage) notify(successMessage);
      await loadAll();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        fallbackError;
      notify(msg, true);
    }
  };

  const loadAll = useCallback(async () => {
    if (!permissionsLoaded) return;

    const currentPermissions = permissionsKey ? permissionsKey.split(',') : [];
    const canSellers = hasAdminPermission(
      currentPermissions,
      'VERIFY_SELLERS',
      'MANAGE_USERS',
      'READ_ONLY'
    );
    const canListings = hasAdminPermission(currentPermissions, 'MODERATE_LISTINGS', 'READ_ONLY');
    const canFinance = hasAdminPermission(
      currentPermissions,
      'MANAGE_ORDERS_REFUNDS',
      'MANAGE_FINANCE',
      'VIEW_ANALYTICS',
      'READ_ONLY'
    );
    const canMarketing = hasAdminPermission(
      currentPermissions,
      'MANAGE_FEATURED_ADS',
      'READ_ONLY'
    );
    const canDeliveries = hasAdminPermission(
      currentPermissions,
      'MANAGE_DELIVERIES',
      'VERIFY_SELLERS',
      'MANAGE_USERS',
      'MANAGE_ORDERS_REFUNDS',
      'READ_ONLY'
    );

    try {
      const [ovRes, listRes, planRes, tktRes, selRes, catRes, cfgRes, finRes, monRes, mktRes, ridersRes] =
        await Promise.all([
          adminEnterpriseApi
            .getAnalyticsOverview({ range, from: customFrom, to: customTo })
            .catch(() => null),
          canListings
            ? sellerApi.getAdminListings(statusFilter).catch(() => null)
            : Promise.resolve(null),
          sellerApi.getAdminPromotionPlans().catch(() => null),
          sellerApi.getAdminSupportTickets().catch(() => null),
          canSellers
            ? sellerApi
                .getAdminSellers({
                  status: sellerStatusFilter !== 'ALL' ? sellerStatusFilter : undefined,
                  q: sellerSearchQuery.trim() || undefined,
                  fromDate: sellerFromDate || undefined,
                  toDate: sellerToDate || undefined,
                })
                .catch(() => null)
            : Promise.resolve(null),
          sellerApi.getAdminCategories().catch(() => null),
          sellerApi.getAdminPlatformConfig().catch(() => null),
          canFinance ? sellerApi.getAdminFinance().catch(() => null) : Promise.resolve(null),
          sellerApi.getAdminMonitoring().catch(() => null),
          canMarketing
            ? adminEnterpriseApi.getMarketingOversight().catch(() => null)
            : Promise.resolve(null),
          canDeliveries
            ? deliveryApi.getAdminRiders({ verificationStatus: 'PENDING' }).catch(() => null)
            : Promise.resolve(null),
        ]);

      if (ovRes?.data?.data) setOverview(ovRes.data.data);
      if (listRes?.data?.data) setListings(listRes.data.data.items || []);
      if (planRes?.data?.data) setPlans(planRes.data.data.plans || []);
      if (tktRes?.data?.data) {
        setTickets(
          (tktRes.data.data.tickets || []) as Array<
            SupportTicketItem & { userId?: { name?: string; email?: string } }
          >
        );
      }
      if (selRes?.data?.data) {
        setSellers((selRes.data.data.sellers || []) as unknown as AdminSellerRecord[]);
      }

      if (catRes?.data?.data) {
        const cats = catRes.data.data.categories || [];
        setCategories(cats);
        const nextCatEdits: Record<
          string,
          { name: string; subcategories: string; policyNote: string; isActive: boolean }
        > = {};
        cats.forEach((c) => {
          nextCatEdits[c._id] = {
            name: c.name,
            subcategories: (c.subcategories || []).join(', '),
            policyNote: c.policyNote || '',
            isActive: c.isActive !== false,
          };
        });
        setCatEdits(nextCatEdits);
      }

      if (cfgRes?.data?.data) {
        const cfg = (cfgRes.data.data.config || {}) as Record<string, unknown>;
        setPlatformConfig({
          commissionRate: Number(cfg.commissionRate ?? 0.05),
          prohibitedKeywordsText: Array.isArray(cfg.prohibitedKeywords)
            ? (cfg.prohibitedKeywords as string[]).join(', ')
            : '',
          autoModerationEnabled: cfg.autoModerationEnabled !== false,
          aiDailyLimitPerSeller: Number(cfg.aiDailyLimitPerSeller ?? 25),
        });
      }

      if (finRes?.data?.data) {
        setFinance({
          transactions: finRes.data.data.transactions || [],
          pendingPayouts: finRes.data.data.pendingPayouts || [],
          orders: (finRes.data.data.orders || []) as Array<
            OrderItem & { sellerId?: { name?: string } }
          >,
          payments: finRes.data.data.payments || [],
          paymentSummary: finRes.data.data.paymentSummary || {
            totalSuccessfulPayments: 0,
            pendingPayments: 0,
            failedPayments: 0,
            refundedPayments: 0,
            totalTransactionAmount: 0,
          },
        });
      }
      if (monRes?.data?.data) setMonitoring(monRes.data.data || {});
      if (mktRes?.data?.data) setMarketingOversight(mktRes.data.data);
      if (ridersRes?.data?.data?.riders) {
        setPendingRidersCount(ridersRes.data.data.riders.length);
      }
    } catch {
      notify('Some admin modules could not be loaded (check permissions).', true);
    } finally {
      setLoading(false);
    }
  }, [
    statusFilter,
    sellerStatusFilter,
    sellerSearchQuery,
    sellerFromDate,
    sellerToDate,
    range,
    customFrom,
    customTo,
    permissionsLoaded,
    permissionsKey,
  ]);

  const loadAllRef = useRef(loadAll);
  loadAllRef.current = loadAll;

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const token = getAccessToken();
    if (!token) return;

    let disposed = false;
    let sock: ReturnType<typeof io> | null = null;

    // Defer connect past React StrictMode's synchronous dev unmount so in-flight handshakes are never aborted
    const connectTimer = window.setTimeout(() => {
      if (disposed) return;
      sock = io(getSocketBaseUrl(), {
        auth: (cb) => cb({ token: getAccessToken() }),
        transports: ['polling', 'websocket'],
        withCredentials: true,
      });
      sock.on('admin:event', (evt: { type: string }) => {
        setLiveAlert(`Live platform event: ${evt.type}`);
        loadAllRef.current();
      });
    }, 0);

    return () => {
      disposed = true;
      window.clearTimeout(connectTimer);
      if (sock) {
        sock.disconnect();
        sock = null;
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (kycPreview?.url) URL.revokeObjectURL(kycPreview.url);
    };
  }, [kycPreview]);

  const handleModerate = async (
    id: string,
    decision: 'APPROVE' | 'REJECT' | 'BLOCK' | 'SUSPEND' | 'REMOVE'
  ) => {
    try {
      await sellerApi.moderateListing(id, {
        decision,
        rejectionReason:
          rejectReasons[id] ||
          (decision === 'APPROVE' ? '' : `Listing ${decision.toLowerCase()}d by administrator`),
      });
      notify(`Listing ${decision.toLowerCase()}d.`);
      await loadAll();
    } catch {
      notify('Could not update listing moderation.', true);
    }
  };

  const handleViewKyc = async (userId: string, label: string) => {
    try {
      const res = await apiClient.get(`/admin/sellers/${userId}/kyc-document`, { responseType: 'blob' });
      const blob = res.data as Blob;
      setKycPreview({ url: URL.createObjectURL(blob), mime: blob.type || 'application/octet-stream', label });
    } catch {
      notify('No KYC document uploaded or insufficient permission.', true);
    }
  };

  const handleVerifySeller = async (
    sellerId: string,
    decision: 'verify' | 'reject',
    docReq = false
  ) => {
    const reason = (kycReasons[sellerId] || '').trim();
    if (decision === 'verify' && !docReq) {
      await runAdminAction(
        () =>
          sellerApi
            .approveAdminSeller(sellerId, {
              isVerifiedSeller: true,
              reason,
            })
            .then(() => undefined),
        'Seller approved and activated.',
        'Could not approve seller application.'
      );
    } else if (docReq) {
      await runAdminAction(
        () =>
          sellerApi
            .requestSellerInfoAdmin(sellerId, {
              reason: reason.length >= 3 ? reason : 'Additional business/KYC documents required',
            })
            .then(() => undefined),
        'Requested additional KYC documents from seller.',
        'Could not request KYC documents.'
      );
    } else {
      await runAdminAction(
        () =>
          sellerApi
            .rejectAdminSeller(sellerId, {
              reason: reason.length >= 3 ? reason : 'Application rejected after compliance review',
              resubmissionAllowed: true,
            })
            .then(() => undefined),
        'Seller application rejected.',
        'Could not reject seller application.'
      );
    }
  };

  const handleOpenTicketThread = async (ticket: SupportTicketItem) => {
    try {
      const res = await apiClient.get<{ data: { ticket: SupportTicketItem; messages: SupportMessageItem[] } }>(
        `/admin/support-tickets/${ticket._id}`
      );
      setActiveTicket(res.data.data.ticket);
      setTicketThread(res.data.data.messages || []);
    } catch {
      notify('Could not open support ticket thread.', true);
    }
  };

  const handleSendTicketReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !ticketReply.trim()) return;
    try {
      await sellerApi.replyAdminSupportTicket(activeTicket._id, {
        body: ticketReply.trim(),
        status: 'WAITING_FOR_CUSTOMER',
      });
      setTicketReply('');
      await handleOpenTicketThread(activeTicket);
      await loadAll();
      notify('Reply posted.');
    } catch {
      notify('Could not post support reply.', true);
    }
  };

  const flaggedReviews = (monitoring.flaggedReviews as SellerReviewItem[]) || [];

  return (
    <div className="space-y-6">
      {liveAlert && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800">
          <span>{liveAlert}</span>
          <button type="button" onClick={() => setLiveAlert('')}>Dismiss</button>
        </div>
      )}
      {pendingRidersCount > 0 && activeTab !== 'deliveries' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-300 bg-orange-50 px-4 py-3 text-xs text-orange-900">
          <span className="font-bold">
            Delivery Boy Registration Request(s) Pending Approval: {pendingRidersCount} applicant(s) waiting for Admin verification before account registration activates.
          </span>
          <button
            type="button"
            onClick={() => setSearchParams({ section: 'deliveries', tab: 'RIDERS' })}
            className="rounded-full bg-orange-600 px-4 py-1.5 text-xs font-extrabold text-white hover:bg-orange-700"
          >
            Review &amp; Approve Delivery Requests -&gt;
          </button>
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-[var(--color-success-border)] bg-[var(--color-success-bg)] px-4 py-2.5 text-sm text-[var(--color-success-text)]">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Quick Mobile Section Switcher */}
      <div className="flex flex-wrap gap-1.5 md:hidden">
        {visibleMobileSections.map((item) => (
          <button
            key={item.section}
            type="button"
            onClick={() => setSearchParams({ section: item.section })}
            className={`rounded-full px-3 py-1 text-[11px] font-bold ${activeTab === item.section ? 'btn-primary' : 'btn-soft'}`}
          >
            {item.shortLabel}
          </button>
        ))}
      </div>

      {!permissionsLoaded ? (
        <DashboardSkeleton />
      ) : !canAccessCurrentSection ? (
        <div className="market-card space-y-2 p-6 text-sm">
          <h2 className="font-serif-display text-lg font-bold">Module Access Restricted</h2>
          <p className="text-[var(--color-text-muted)]">
            Your assigned admin role ({roleMeta?.roleTitle || 'Admin'}) does not include permission for the{' '}
            <span className="font-semibold">{activeTab}</span> section. Ask Super Admin to grant access if needed.
          </p>
        </div>
      ) : null}

      {canAccessCurrentSection && activeTab === 'overview' && (
        loading && !overview ? (
          <DashboardSkeleton />
        ) : (
          <AdminOverviewSection
            data={overview}
            loading={loading}
            range={range}
            setRange={setRange}
            customFrom={customFrom}
            setCustomFrom={setCustomFrom}
            customTo={customTo}
            setCustomTo={setCustomTo}
          />
        )
      )}

      {canAccessCurrentSection && activeTab === 'customers' && (
        <AdminCustomersPanel onNotify={notify} permissions={permissions} />
      )}

      {canAccessCurrentSection && activeTab === 'sellers' && (
        <div className="market-card space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-serif-display text-lg font-bold">
              Seller Applications, Verification &amp; Approval ({sellers.length})
            </h2>
            <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
              {['ALL', 'PENDING', 'UNDER_REVIEW', 'DOCUMENTS_REQUIRED', 'APPROVED', 'REJECTED', 'SUSPENDED', 'BLOCKED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setSellerStatusFilter(st)}
                  className={`rounded-full px-3 py-1 transition ${
                    sellerStatusFilter === st
                      ? 'bg-[var(--color-primary)] text-white'
                      : 'bg-[var(--color-surface-soft)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/40 p-3 text-xs">
            <input
              type="text"
              value={sellerSearchQuery}
              onChange={(e) => setSellerSearchQuery(e.target.value)}
              placeholder="Search applicant, store, phone, city..."
              className="market-input min-w-[200px] flex-1 rounded-lg px-3 py-1.5"
            />
            <label className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
              <span>From</span>
              <input
                type="date"
                value={sellerFromDate}
                onChange={(e) => setSellerFromDate(e.target.value)}
                className="market-input rounded-lg px-2.5 py-1"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
              <span>To</span>
              <input
                type="date"
                value={sellerToDate}
                onChange={(e) => setSellerToDate(e.target.value)}
                className="market-input rounded-lg px-2.5 py-1"
              />
            </label>
            {(sellerSearchQuery || sellerFromDate || sellerToDate) && (
              <button
                type="button"
                onClick={() => {
                  setSellerSearchQuery('');
                  setSellerFromDate('');
                  setSellerToDate('');
                }}
                className="btn-soft rounded-full px-3 py-1 font-semibold"
              >
                Reset Dates
              </button>
            )}
          </div>

          {sellers
            .filter((s) =>
              sellerStatusFilter === 'ALL'
                ? true
                : sellerStatusFilter === 'DOCUMENTS_REQUIRED'
                  ? s.verificationStatus === 'DOCUMENTS_REQUIRED'
                  : sellerStatusFilter === 'BLOCKED'
                    ? typeof s.userId !== 'string' && s.userId?.sellerStatus === 'BLOCKED'
                    : (s.approvalStatus || 'PENDING') === sellerStatusFilter
            )
            .map((s) => {
              const uid = typeof s.userId === 'string' ? s.userId : s.userId?._id || '';
              const name =
                s.displayName || (typeof s.userId !== 'string' ? s.userId?.name : '') || 'Seller';
              const userEmail = typeof s.userId !== 'string' ? s.userId?.email : '';
              const isSuspended =
                s.suspensionStatus === 'SUSPENDED' || s.approvalStatus === 'SUSPENDED';
              const addressSummary = [
                s.businessAddress?.line1 || s.address,
                s.businessAddress?.city || s.city,
                s.businessAddress?.state || s.state,
                s.businessAddress?.pincode || s.pincode,
              ]
                .filter(Boolean)
                .join(', ');
              return (
                <div
                  key={s._id}
                  className="space-y-3 rounded-xl border border-[var(--color-border)] p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold">{s.storeName || name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-bold ${
                          s.approvalStatus === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-700'
                            : s.approvalStatus === 'REJECTED' || s.approvalStatus === 'SUSPENDED'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        Approval: {s.approvalStatus || 'PENDING'}
                      </span>
                      <span className="rounded-full bg-[var(--color-surface-soft)] px-2 py-0.5 font-bold">
                        Verification: {s.verificationStatus || s.verification?.kycStatus || s.kycStatus || 'UNVERIFIED'}
                      </span>
                      {s.isVerifiedSeller && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 font-bold text-emerald-700">
                          <BadgeCheck className="h-3 w-3" /> Verified
                        </span>
                      )}
                      {isSuspended && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-700">
                          SUSPENDED
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link
                        to={`/admin/sellers/${s._id}`}
                        className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold"
                      >
                        <Eye className="h-3.5 w-3.5" /> View Details
                      </Link>
                      {s.verification?.kycDocumentPath && (
                        <button
                          type="button"
                          onClick={() => handleViewKyc(uid, `${name} KYC`)}
                          className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold"
                        >
                          <Eye className="h-3.5 w-3.5" /> View KYC Doc
                        </button>
                      )}
                      {s.store && (
                        <button
                          type="button"
                          onClick={() =>
                            runAdminAction(
                              () =>
                                sellerApi
                                  .toggleFeaturedStore(uid, !s.store?.isFeaturedStore)
                                  .then(() => undefined),
                              'Featured store updated.'
                            )
                          }
                          className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold"
                        >
                          <Store className="h-3.5 w-3.5" />{' '}
                          {s.store.isFeaturedStore ? 'Unfeature Store' : 'Feature Store'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Structured Seller Application Details Summary */}
                  <div className="grid gap-2 rounded-lg bg-[var(--color-surface-soft)]/50 p-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <span className="font-semibold text-[var(--color-text)]">Applicant:</span>{' '}
                      {name} ({userEmail || '—'})
                    </div>
                    <div>
                      <span className="font-semibold text-[var(--color-text)]">Account Status:</span>{' '}
                      {typeof s.userId !== 'string' ? s.userId?.sellerStatus || '—' : '—'} ·{' '}
                      <span className="font-semibold text-[var(--color-text)]">Roles:</span>{' '}
                      {typeof s.userId !== 'string' && s.userId?.roles?.length
                        ? s.userId.roles.join(', ')
                        : '—'}
                    </div>
                    <div>
                      <span className="font-semibold text-[var(--color-text)]">Business Phone:</span>{' '}
                      {s.businessPhone || s.application?.mobile || s.phone || '—'} ·{' '}
                      <span className="font-semibold text-[var(--color-text)]">Type:</span>{' '}
                      {s.application?.sellerType || s.businessType || 'INDIVIDUAL'}
                    </div>
                    <div>
                      <span className="font-semibold text-[var(--color-text)]">Submitted:</span>{' '}
                      {s.submittedAt || s.application?.createdAt || s.createdAt
                        ? new Date(
                            s.submittedAt || s.application?.createdAt || s.createdAt || ''
                          ).toLocaleDateString('en-IN')
                        : '—'}
                    </div>
                    <div className="sm:col-span-2">
                      <span className="font-semibold text-[var(--color-text)]">Business Address:</span>{' '}
                      {addressSummary || 'Not specified'}
                    </div>
                    <div>
                      <span className="font-semibold text-[var(--color-text)]">KYC Docs:</span>{' '}
                      {s.businessDocuments?.length
                        ? s.businessDocuments.map((d) => `${d.documentType} (••••${d.documentLast4 || ''})`).join(', ')
                        : s.application?.documents?.length
                          ? s.application.documents
                              .map((d) => `${d.documentType}${d.documentLast4 ? ` (••••${d.documentLast4})` : ''}`)
                              .join(', ')
                          : s.verification?.kycDocumentType || 'None uploaded'}
                      {s.application?.history?.length ? (
                        <span className="ml-2 text-[var(--color-text-muted)]">
                          · {s.application.history.length} audit event{s.application.history.length > 1 ? 's' : ''}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {s.rejectionReason && (
                    <p className="text-red-600">
                      <strong>Rejection Reason:</strong> {s.rejectionReason}
                    </p>
                  )}

                  {s.verification?.appealStatus === 'SUBMITTED' && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-amber-950">
                      <p className="font-bold">Appeal: {s.verification.appealReason}</p>
                      <button
                        type="button"
                        onClick={() =>
                          runAdminAction(
                            () =>
                              sellerApi
                                .suspendAdminSeller(s._id, {
                                  suspended: false,
                                  appealDecision: 'APPROVED',
                                })
                                .then(() => undefined),
                            'Seller appeal approved.'
                          )
                        }
                        className="mt-1 rounded-full bg-emerald-600 px-3 py-1 font-bold text-white"
                      >
                        Approve Appeal &amp; Reactivate
                      </button>
                    </div>
                  )}

                  <div className="grid gap-2 md:grid-cols-2">
                    <div className="flex flex-wrap gap-1.5">
                      <input
                        type="text"
                        value={kycReasons[s._id] || ''}
                        onChange={(e) => setKycReasons((p) => ({ ...p, [s._id]: e.target.value }))}
                        placeholder="Reviewer notes / rejection reason"
                        className="market-input flex-1 rounded-lg px-2.5 py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() => handleVerifySeller(s._id, 'verify')}
                        className="rounded-full bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerifySeller(s._id, 'reject', true)}
                        className="rounded-full bg-amber-600 px-3 py-1.5 font-semibold text-white"
                      >
                        Req. Docs
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerifySeller(s._id, 'reject')}
                        className="rounded-full bg-slate-700 px-3 py-1.5 font-semibold text-white"
                      >
                        Reject
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <input
                        type="text"
                        value={suspendReasons[s._id] || ''}
                        onChange={(e) => setSuspendReasons((p) => ({ ...p, [s._id]: e.target.value }))}
                        placeholder="Suspension reason"
                        className="market-input flex-1 rounded-lg px-2.5 py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          runAdminAction(
                            () =>
                              isSuspended
                                ? sellerApi
                                    .reactivateAdminSeller(s._id, {
                                      reason: suspendReasons[s._id] || '',
                                    })
                                    .then(() => undefined)
                                : sellerApi
                                    .suspendAdminSeller(s._id, {
                                      suspended: true,
                                      reason: suspendReasons[s._id] || '',
                                    })
                                    .then(() => undefined),
                            isSuspended ? 'Seller reactivated.' : 'Seller suspended.'
                          )
                        }
                        className={`rounded-full px-3 py-1.5 font-semibold text-white ${
                          isSuspended ? 'bg-blue-600' : 'bg-red-600'
                        }`}
                      >
                        {isSuspended ? 'Reactivate' : 'Suspend'}
                      </button>
                      {!isSuspended && (
                        <button
                          type="button"
                          onClick={() =>
                            runAdminAction(
                              () =>
                                sellerApi
                                  .suspendAdminSeller(s._id, {
                                    suspended: true,
                                    blocked: true,
                                    reason: suspendReasons[s._id] || 'Account-wide policy block by Admin',
                                  })
                                  .then(() => undefined),
                              'Account and seller access blocked across platform.'
                            )
                          }
                          className="rounded-full bg-rose-900 px-3 py-1.5 font-semibold text-white"
                        >
                          Block Account
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
        </div>
      )}

      {canAccessCurrentSection && activeTab === 'moderation' && (
        <div className="market-card space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-serif-display text-lg font-bold">Product &amp; Listing Moderation Console</h2>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="market-input rounded-xl px-3 py-1.5 text-xs font-semibold">
              <option value="PENDING_APPROVAL">Pending Approval</option>
              <option value="ACTIVE">Active</option>
              <option value="RESERVED">Reserved</option>
              <option value="REJECTED">Rejected</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="REMOVED">Removed</option>
              <option value="SOLD">Sold</option>
              <option value="ALL">All Listings</option>
            </select>
          </div>
          {listings.map((l) => (
            <div key={l._id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--color-border)] p-4 text-xs">
              <div>
                <p className="text-sm font-bold">{l.title}</p>
                <p className="text-[var(--color-text-muted)]">
                  {l.category} · ₹{l.price.toLocaleString('en-IN')} · {l.location?.city} · Status: <strong>{l.status}</strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={rejectReasons[l._id] || ''}
                  onChange={(e) => setRejectReasons((p) => ({ ...p, [l._id]: e.target.value }))}
                  placeholder="Rejection / correction note"
                  className="market-input rounded-lg px-2.5 py-1.5"
                />
                <button
                  type="button"
                  onClick={() => runAdminAction(
                    () => adminEnterpriseApi.toggleFeaturedListing(l._id, !(l.activePromotion?.boostScore)).then(() => undefined),
                    'Listing featured boost updated.'
                  )}
                  className="btn-soft rounded-full px-3 py-1.5 font-semibold"
                >
                  {l.activePromotion?.boostScore ? 'Unfeature' : 'Feature'}
                </button>
                <button type="button" onClick={() => handleModerate(l._id, 'APPROVE')} className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1.5 font-semibold text-white">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                </button>
                <button type="button" onClick={() => handleModerate(l._id, 'REJECT')} className="inline-flex items-center gap-1 rounded-full bg-red-600 px-3 py-1.5 font-semibold text-white">
                  <XCircle className="h-3.5 w-3.5" /> Reject
                </button>
                <button type="button" onClick={() => handleModerate(l._id, 'SUSPEND')} className="inline-flex items-center gap-1 rounded-full bg-amber-600 px-3 py-1.5 font-semibold text-white">
                  Suspend
                </button>
                <button type="button" onClick={() => handleModerate(l._id, 'REMOVE')} className="inline-flex items-center gap-1 rounded-full border border-red-300 px-3 py-1.5 font-semibold text-red-700">
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {canAccessCurrentSection && activeTab === 'catalog' && (
        <div className="space-y-6">
          <div className="market-card space-y-4 p-6 text-xs">
            <h2 className="font-serif-display text-lg font-bold">Categories Management &amp; Prohibited Keywords</h2>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="New category name"
                className="market-input rounded-xl px-3 py-2"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!newCatName.trim()) return;
                  await adminEnterpriseApi.createCategory({ name: newCatName.trim() });
                  setNewCatName('');
                  notify('Category added.');
                  await loadAll();
                }}
                className="btn-primary inline-flex items-center gap-1 rounded-xl px-4 py-2 font-bold"
              >
                <Plus className="h-4 w-4" /> Add Category
              </button>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {categories.map((c) => {
                const edit = catEdits[c._id] || { name: c.name, subcategories: '', policyNote: '', isActive: true };
                return (
                  <div key={c._id} className="space-y-2 rounded-xl border border-[var(--color-border)] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={edit.name}
                        onChange={(e) => setCatEdits((p) => ({ ...p, [c._id]: { ...edit, name: e.target.value } }))}
                        className="market-input flex-1 rounded-lg px-2.5 py-1.5 font-bold"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminEnterpriseApi.deleteCategory(c._id);
                            notify(`Deleted category ${c.name}.`);
                            await loadAll();
                          } catch {
                            notify('Category still has listings and cannot be deleted directly.', true);
                          }
                        }}
                        className="text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={edit.subcategories}
                      onChange={(e) => setCatEdits((p) => ({ ...p, [c._id]: { ...edit, subcategories: e.target.value } }))}
                      placeholder="Subcategories (comma-separated)"
                      className="market-input w-full rounded-lg px-2.5 py-1.5"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await sellerApi.updateAdminCategory(c._id, {
                          name: edit.name,
                          subcategories: edit.subcategories.split(',').map((x) => x.trim()).filter(Boolean),
                          isActive: edit.isActive,
                        });
                        notify(`Saved ${edit.name}.`);
                        await loadAll();
                      }}
                      className="btn-soft rounded-full px-3.5 py-1 font-semibold"
                    >
                      Save Category
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-[var(--color-border)] pt-4 space-y-2">
              <p className="font-bold">Platform Commission Rate &amp; Prohibited Keywords</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="number"
                  step="0.01"
                  value={platformConfig.commissionRate}
                  onChange={(e) => setPlatformConfig({ ...platformConfig, commissionRate: Number(e.target.value) })}
                  className="market-input rounded-xl px-3 py-2"
                />
                <input
                  type="text"
                  value={platformConfig.prohibitedKeywordsText}
                  onChange={(e) => setPlatformConfig({ ...platformConfig, prohibitedKeywordsText: e.target.value })}
                  placeholder="Prohibited keywords comma separated"
                  className="market-input rounded-xl px-3 py-2"
                />
              </div>
              <button
                type="button"
                onClick={async () => {
                  await sellerApi.updateAdminPlatformConfig({
                    commissionRate: platformConfig.commissionRate,
                    prohibitedKeywords: platformConfig.prohibitedKeywordsText.split(',').map((s) => s.trim()).filter(Boolean),
                  });
                  notify('Platform commission & prohibited list saved.');
                }}
                className="btn-primary rounded-full px-5 py-2 font-bold"
              >
                Save Moderation Rules
              </button>
            </div>
          </div>
        </div>
      )}

      {canAccessCurrentSection && activeTab === 'finance' && (
        <div className="space-y-6 text-xs">
          {/* Payment Monitoring Strip */}
          <div className="grid gap-3 sm:grid-cols-5">
            <div className="market-card p-4">
              <p className="text-[var(--color-text-muted)]">Successful Payments</p>
              <p className="mt-1 text-lg font-extrabold text-emerald-600">
                {finance.paymentSummary.totalSuccessfulPayments}
              </p>
            </div>
            <div className="market-card p-4">
              <p className="text-[var(--color-text-muted)]">Pending Payments</p>
              <p className="mt-1 text-lg font-extrabold text-amber-600">
                {finance.paymentSummary.pendingPayments}
              </p>
            </div>
            <div className="market-card p-4">
              <p className="text-[var(--color-text-muted)]">Failed Attempts</p>
              <p className="mt-1 text-lg font-extrabold text-red-600">
                {finance.paymentSummary.failedPayments}
              </p>
            </div>
            <div className="market-card p-4">
              <p className="text-[var(--color-text-muted)]">Refunded Payments</p>
              <p className="mt-1 text-lg font-extrabold text-slate-700">
                {finance.paymentSummary.refundedPayments}
              </p>
            </div>
            <div className="market-card p-4">
              <p className="text-[var(--color-text-muted)]">Total Transaction Volume</p>
              <p className="mt-1 text-lg font-extrabold text-orange-600">
                ₹{Number(finance.paymentSummary.totalTransactionAmount || 0).toLocaleString('en-IN')}
              </p>
            </div>
          </div>

          {/* Razorpay Payment Attempts Ledger */}
          <div className="market-card space-y-3 p-6">
            <h2 className="font-serif-display text-lg font-bold">
              Razorpay Payment Attempts ({finance.payments.length})
            </h2>
            {finance.payments.length === 0 ? (
              <p className="text-[var(--color-text-muted)]">No payment attempts logged yet.</p>
            ) : (
              finance.payments.map((p) => (
                <div
                  key={p._id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] p-3"
                >
                  <div>
                    <p className="font-bold">
                      {p.paymentNumber} · ₹{Number(p.amount || 0).toLocaleString('en-IN')} ({p.status})
                    </p>
                    <p className="text-[var(--color-text-muted)]">
                      Order #{typeof p.orderId === 'object' ? p.orderId?.orderNumber : p.orderId} ·{' '}
                      {p.razorpayPaymentId || p.razorpayOrderId || p.method}
                      {p.failureReason ? ` · ${p.failureReason}` : ''}
                    </p>
                  </div>
                  <span className="font-semibold text-[var(--color-text-muted)]">
                    Attempt #{p.attemptNumber}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="market-card space-y-3 p-6">
            <h2 className="font-serif-display text-lg font-bold">Pending Seller Payouts ({finance.pendingPayouts.length})</h2>
            {finance.pendingPayouts.map((tx) => (
              <div key={tx._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] p-3">
                <span className="font-bold">{tx.reference} · ₹{Math.abs(tx.netAmount).toLocaleString('en-IN')}</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => runAdminAction(() => sellerApi.processAdminPayout(tx._id, 'APPROVE').then(() => undefined), 'Payout approved.')} className="rounded-full bg-emerald-600 px-3 py-1 font-bold text-white">Approve</button>
                  <button type="button" onClick={() => runAdminAction(() => sellerApi.processAdminPayout(tx._id, 'REJECT').then(() => undefined), 'Payout rejected & balance refunded.')} className="rounded-full bg-red-600 px-3 py-1 font-bold text-white">Reject</button>
                </div>
              </div>
            ))}
          </div>

          <div className="market-card space-y-3 p-6">
            <h2 className="font-serif-display text-lg font-bold">Orders &amp; Refunds ({finance.orders.length})</h2>
            {finance.orders.map((ord) => (
              <div key={ord._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] p-3">
                <span><strong>{ord.orderNumber}</strong> · ₹{ord.totalAmount.toLocaleString('en-IN')} · {ord.status} ({ord.paymentStatus})</span>
                {ord.status !== 'REFUNDED' && ord.paymentStatus !== 'REFUND_PENDING' && (
                  <div className="flex gap-2">
                    <input type="text" value={refundReasons[ord._id] || ''} onChange={(e) => setRefundReasons((p) => ({ ...p, [ord._id]: e.target.value }))} placeholder="Refund note" className="market-input rounded-lg px-2 py-1" />
                    <input type="number" min="1" max={ord.totalAmount} value={refundAmounts[ord._id] || ''} onChange={(e) => setRefundAmounts((p) => ({ ...p, [ord._id]: e.target.value }))} placeholder={`Full ₹${ord.totalAmount}`} className="market-input rounded-lg px-2 py-1" />
                    <button type="button" onClick={() => runAdminAction(() => sellerApi.refundAdminOrder(ord._id, refundReasons[ord._id] || 'Admin refund', refundAmounts[ord._id] ? Number(refundAmounts[ord._id]) : undefined).then(() => undefined), `Refund initiated for ${ord.orderNumber}.`)} className="rounded-full bg-amber-600 px-3 py-1 font-bold text-white">Refund</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {canAccessCurrentSection && (activeTab === 'disputes' || activeTab === 'monitoring') && (
        <div className="space-y-6">
          <AdminDisputesAndReportsPanel
            tickets={tickets}
            onReload={loadAll}
            onNotify={notify}
            permissions={permissions}
          />
          {flaggedReviews.length > 0 && (
            <div className="market-card space-y-2 p-6 text-xs">
              <h3 className="font-bold">Flagged Reviews Moderation</h3>
              {flaggedReviews.map((r) => (
                <div key={r._id} className="flex items-center justify-between rounded-xl border border-[var(--color-border)] p-3">
                  <span>{r.rating}★ — {r.comment}</span>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => runAdminAction(() => sellerApi.moderateAdminReview(r._id, 'VISIBLE').then(() => undefined), 'Review marked visible.')} className="rounded-full bg-emerald-600 px-3 py-1 font-bold text-white">Visible</button>
                    <button type="button" onClick={() => runAdminAction(() => sellerApi.moderateAdminReview(r._id, 'HIDDEN').then(() => undefined), 'Review hidden.')} className="rounded-full bg-red-600 px-3 py-1 font-bold text-white">Hide</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {canAccessCurrentSection && activeTab === 'plans' && (
        <div className="space-y-6 text-xs">
          <div className="market-card space-y-4 p-6">
            <h2 className="font-serif-display text-lg font-bold">Promotion Plans &amp; Broadcasts</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {plans.map((p, idx) => (
                <div key={p.key} className="space-y-2 rounded-xl border border-[var(--color-border)] p-3.5">
                  <p className="font-bold">{p.title}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" value={p.price} onChange={(e) => setPlans((prev) => prev.map((x, i) => i === idx ? { ...x, price: Number(e.target.value) } : x))} className="market-input rounded-lg px-2 py-1" />
                    <input type="number" value={p.durationDays} onChange={(e) => setPlans((prev) => prev.map((x, i) => i === idx ? { ...x, durationDays: Number(e.target.value) } : x))} className="market-input rounded-lg px-2 py-1" />
                  </div>
                  <button type="button" onClick={() => sellerApi.updateAdminPromotionPlan(p.key, { price: p.price, durationDays: p.durationDays }).then(() => notify('Plan updated.'))} className="btn-primary rounded-full px-3.5 py-1 font-semibold">Save</button>
                </div>
              ))}
            </div>

            <div className="border-t border-[var(--color-border)] pt-4 space-y-2">
              <h3 className="flex items-center gap-1.5 font-bold"><BellRing className="h-4 w-4 text-orange-500" /> Broadcast Platform Announcement</h3>
              <input type="text" value={broadcast.title} onChange={(e) => setBroadcast({ ...broadcast, title: e.target.value })} placeholder="Announcement Title" className="market-input w-full rounded-xl px-3 py-2" />
              <textarea rows={2} value={broadcast.body} onChange={(e) => setBroadcast({ ...broadcast, body: e.target.value })} placeholder="Message body..." className="market-input w-full rounded-xl px-3 py-2" />
              <button
                type="button"
                onClick={async () => {
                  const res = await sellerApi.broadcastAdminNotification(broadcast);
                  setBroadcast({ title: '', body: '', link: '/seller/notifications' });
                  notify(`Broadcast sent to ${res.data.data.recipientCount} sellers.`);
                }}
                className="btn-primary rounded-full px-5 py-2 font-bold"
              >
                Send Broadcast
              </button>
            </div>

            <div className="border-t border-[var(--color-border)] pt-4">
              <h3 className="font-bold">Seller Coupons Oversight ({marketingOversight.coupons.length})</h3>
              <div className="mt-2 space-y-1.5">
                {marketingOversight.coupons.map((cp) => (
                  <div key={String(cp._id)} className="flex items-center justify-between rounded-lg border border-[var(--color-border)] p-2">
                    <span><strong>{String(cp.code)}</strong> · {String(cp.discountValue)} ({String(cp.discountType)})</span>
                    <button type="button" onClick={() => adminEnterpriseApi.toggleCoupon(String(cp._id), !cp.isActive).then(loadAll)} className="btn-soft rounded-full px-3 py-1 font-semibold">
                      {cp.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {canAccessCurrentSection && activeTab === 'tickets' && (
        <div className="market-card space-y-3 p-6 text-xs">
          <h2 className="font-serif-display text-lg font-bold">Support Tickets &amp; Resolution Desk ({tickets.length})</h2>
          {tickets.map((t) => (
            <div key={t._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] p-3.5">
              <div>
                <p className="font-bold">{t.ticketNumber} · {t.subject} ({t.type})</p>
                <p className="text-[var(--color-text-muted)]">{t.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => handleOpenTicketThread(t)} className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold">
                  <MessageSquare className="h-3.5 w-3.5" /> Reply Thread
                </button>
                <select
                  value={t.status}
                  onChange={async (e) => {
                    await sellerApi.updateAdminSupportTicket(t._id, { status: e.target.value });
                    await loadAll();
                  }}
                  className="market-input rounded-lg px-2 py-1 font-semibold"
                >
                  <option value="OPEN">OPEN</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="WAITING_FOR_SELLER">WAITING_FOR_SELLER</option>
                  <option value="WAITING_FOR_CUSTOMER">WAITING_FOR_CUSTOMER</option>
                  <option value="RESOLVED">RESOLVED</option>
                  <option value="CLOSED">CLOSED</option>
                </select>
              </div>
            </div>
          ))}
        </div>
      )}

      {canAccessCurrentSection && activeTab === 'deliveries' && (
        <AdminDeliverySection onNotify={notify} permissions={permissions} />
      )}

      {canAccessCurrentSection && (activeTab === 'cms' || activeTab === 'settings') && (
        <AdminCmsAndSettingsPanel onNotify={notify} permissions={permissions} />
      )}

      {kycPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="market-card w-full max-w-2xl p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold">{kycPreview.label}</h3>
              <button type="button" onClick={() => setKycPreview(null)}><X className="h-4 w-4" /></button>
            </div>
            {kycPreview.mime.startsWith('image/') ? (
              <img src={kycPreview.url} alt={kycPreview.label} className="max-h-[70vh] w-full object-contain" />
            ) : (
              <iframe src={kycPreview.url} title={kycPreview.label} className="h-[65vh] w-full rounded-xl border" />
            )}
          </div>
        </div>
      )}

      {activeTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="market-card flex max-h-[80vh] w-full max-w-xl flex-col p-5 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-2">
              <h3 className="font-bold">{activeTicket.ticketNumber} · {activeTicket.subject}</h3>
              <button type="button" onClick={() => setActiveTicket(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="my-3 flex-1 space-y-2 overflow-y-auto">
              {ticketThread.map((m) => (
                <div key={m._id} className="rounded-xl border border-[var(--color-border)] p-2.5">
                  <p className="font-bold opacity-75">{m.senderRole}</p>
                  <p>{m.body}</p>
                </div>
              ))}
            </div>
            <form onSubmit={handleSendTicketReply} className="flex gap-2">
              <input type="text" required value={ticketReply} onChange={(e) => setTicketReply(e.target.value)} placeholder="Admin response..." className="market-input flex-1 rounded-xl px-3 py-2" />
              <button type="submit" className="btn-primary rounded-full px-4 py-2 font-bold">Send</button>
            </form>
          </div>
        </div>
      )}

      {/* Keep Sparkles reference cleanly used in overview hint if needed */}
      <span className="hidden"><Sparkles className="h-3 w-3" /></span>
    </div>
  );
}
