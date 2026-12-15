import { useEffect, useState } from 'react';
import { z } from 'zod';
import {
  Activity,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  Truck,
  UserPlus,
  Users,
} from 'lucide-react';
import { superAdminApi, type PlatformOverview } from '../../api/superAdmin.api';
import { deliveryApi } from '../../api/delivery.api';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import type { AdminAccount, AdminPermission, AuditLogItem } from '../../types/auth.types';
import type { DeliveryPricingConfig, DeliveryVehicleConfig } from '../../types/seller.types';

const createAdminFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(80, 'Full name must be at most 80 characters.'),
  email: z
    .string()
    .trim()
    .email('Enter a valid email address (e.g. staff@swayysl.in).'),
  roleTitle: z
    .string()
    .trim()
    .min(2, 'Role title must be at least 2 characters.')
    .max(60, 'Role title must be at most 60 characters.'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters.')
    .max(100, 'Password must be at most 100 characters.')
    .regex(/[A-Z]/, 'Password must include at least 1 uppercase letter (A-Z).')
    .regex(/[a-z]/, 'Password must include at least 1 lowercase letter (a-z).')
    .regex(/[0-9]/, 'Password must include at least 1 number (0-9).'),
  permissions: z.array(z.string()).min(1, 'Select at least one admin permission.'),
});

const ALL_PERMISSIONS: AdminPermission[] = [
  'MANAGE_USERS',
  'MODERATE_LISTINGS',
  'MANAGE_CATEGORIES',
  'MANAGE_REPORTS',
  'MANAGE_FEATURED_ADS',
  'MANAGE_SUPPORT',
  'VERIFY_SELLERS',
  'MANAGE_ORDERS_REFUNDS',
  'MANAGE_DISPUTES',
  'MANAGE_CMS',
  'MANAGE_FINANCE',
  'MANAGE_DELIVERIES',
  'VIEW_ANALYTICS',
  'VIEW_SECURITY',
  'READ_ONLY',
];

export function SuperAdminDashboardPage() {
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [admins, setAdmins] = useState<AdminAccount[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [security, setSecurity] = useState<{
    rolePresets: Record<string, AdminPermission[]>;
    suspendedUsers: Array<Record<string, unknown>>;
    highRiskSellers: Array<Record<string, unknown>>;
    recentSuspiciousSessions: Array<Record<string, unknown>>;
    securityLogs: AuditLogItem[];
  }>({ rolePresets: {}, suspendedUsers: [], highRiskSellers: [], recentSuspiciousSessions: [], securityLogs: [] });

  const [tab, setTab] = useState<'staff' | 'delivery' | 'security' | 'audit'>('staff');
  const [deliveryPricing, setDeliveryPricing] = useState<DeliveryPricingConfig | null>(null);
  const [deliveryVehicles, setDeliveryVehicles] = useState<DeliveryVehicleConfig[]>([]);
  const [deliveryCitiesText, setDeliveryCitiesText] = useState('');
  const [deliveryLoadError, setDeliveryLoadError] = useState('');
  const [savingDeliveryCfg, setSavingDeliveryCfg] = useState(false);
  const [logActionFilter, setLogActionFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [roleTitle, setRoleTitle] = useState('Admin');
  const [selectedPerms, setSelectedPerms] = useState<AdminPermission[]>([
    'MODERATE_LISTINGS',
    'MANAGE_REPORTS',
  ]);
  const [formError, setFormError] = useState('');
  const [creating, setCreating] = useState(false);

  const passwordChecks = [
    { label: '6+ characters', met: password.length >= 6 },
    { label: '1 uppercase (A-Z)', met: /[A-Z]/.test(password) },
    { label: '1 lowercase (a-z)', met: /[a-z]/.test(password) },
    { label: '1 number (0-9)', met: /[0-9]/.test(password) },
  ];

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [ovRes, admRes, logRes, secRes, delRes] = await Promise.all([
        superAdminApi.getOverview(),
        superAdminApi.getAdmins(),
        superAdminApi.getAuditLogs(1, 25, { action: logActionFilter }),
        superAdminApi.getSecurityCenter().catch(() => null),
        deliveryApi.getSuperAdminDeliveryPricing().catch(() => null),
      ]);
      setOverview(ovRes.data.data);
      setAdmins(admRes.data.data.admins);
      setLogs(logRes.data.data.items);
      if (secRes?.data?.data) setSecurity(secRes.data.data);
      if (delRes?.data?.data) {
        setDeliveryLoadError('');
        setDeliveryPricing(delRes.data.data.pricingConfig);
        setDeliveryVehicles(delRes.data.data.vehicles || []);
        setDeliveryCitiesText((delRes.data.data.pricingConfig?.serviceableCities || []).join(', '));
      } else {
        setDeliveryLoadError('Could not load global delivery pricing rules.');
      }
    } catch {
      setError('Failed to load Super Admin platform data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logActionFilter]);

  const togglePerm = (perm: AdminPermission) => {
    setFormError('');
    setSelectedPerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const applyPreset = (title: string) => {
    setFormError('');
    setRoleTitle(title);
    const preset = security.rolePresets[title];
    if (preset) setSelectedPerms(preset);
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFormError('');
    setSuccess('');

    const normalizedRoleTitle = roleTitle.trim() || 'Admin';
    const parsed = createAdminFormSchema.safeParse({
      name,
      email,
      roleTitle: normalizedRoleTitle,
      password,
      permissions: selectedPerms,
    });

    if (!parsed.success) {
      const uniqueMessages = Array.from(
        new Set(parsed.error.issues.map((issue) => issue.message))
      );
      setFormError(uniqueMessages.join(' '));
      return;
    }

    setCreating(true);
    try {
      await superAdminApi.createAdmin({
        name: parsed.data.name,
        email: parsed.data.email.toLowerCase(),
        password: parsed.data.password,
        roleTitle: parsed.data.roleTitle,
        permissions: selectedPerms,
      });
      setName('');
      setEmail('');
      setPassword('');
      setSuccess(`${parsed.data.roleTitle} account created and permissions assigned.`);
      await loadAll();
    } catch (err: unknown) {
      const responseData = (
        err as {
          response?: {
            data?: {
              message?: string;
              errors?: Array<{ field?: string; message?: string }>;
            };
          };
        }
      )?.response?.data;
      const detailedErrors = responseData?.errors
        ?.map((item) => item.message)
        .filter(Boolean);
      const msg =
        (detailedErrors && detailedErrors.length > 0
          ? Array.from(new Set(detailedErrors)).join(' ')
          : responseData?.message) || 'Could not create admin account.';
      setFormError(msg);
      setError(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleToggleAdminStatus = async (admin: AdminAccount) => {
    setError('');
    setSuccess('');
    try {
      await superAdminApi.updateAdminAccess(admin.id, { isActive: !admin.isActive });
      setSuccess(`Admin ${admin.name} ${!admin.isActive ? 'activated' : 'suspended'}.`);
      await loadAll();
    } catch {
      setError('Failed to update admin status.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="market-card p-5">
          <div className="flex items-center justify-between text-sm text-[var(--color-text-muted)]">
            <span>Marketplace Users</span>
            <Users className="h-4 w-4 text-[var(--color-primary)]" />
          </div>
          {loading ? (
            <SkeletonBlock className="mt-3 h-9 w-20" />
          ) : (
            <p className="mt-3 text-3xl font-bold">{overview?.users.totalUsers ?? 0}</p>
          )}
        </div>

        <div className="market-card p-5">
          <div className="flex items-center justify-between text-sm text-[var(--color-text-muted)]">
            <span>Active Staff Admins</span>
            <ShieldCheck className="h-4 w-4 text-[var(--color-primary)]" />
          </div>
          {loading ? (
            <SkeletonBlock className="mt-3 h-9 w-24" />
          ) : (
            <p className="mt-3 text-3xl font-bold">
              {`${overview?.users.activeAdmins ?? 0} / ${overview?.users.totalAdmins ?? 0}`}
            </p>
          )}
        </div>

        <div className="market-card p-5">
          <div className="flex items-center justify-between text-sm text-[var(--color-text-muted)]">
            <span>Database &amp; Uptime</span>
            <Database className="h-4 w-4 text-[var(--color-primary)]" />
          </div>
          {loading ? (
            <SkeletonBlock className="mt-3 h-7 w-36" />
          ) : (
            <p className="mt-3 text-xl font-bold capitalize">
              {`${overview?.system.databaseStatus ?? 'unknown'} · ${overview?.system.uptimeSeconds ?? 0}s`}
            </p>
          )}
        </div>

        <div className="market-card p-5">
          <div className="flex items-center justify-between text-sm text-[var(--color-text-muted)]">
            <span>Immutable Audit Events</span>
            <Activity className="h-4 w-4 text-[var(--color-primary)]" />
          </div>
          {loading ? (
            <SkeletonBlock className="mt-3 h-9 w-20" />
          ) : (
            <p className="mt-3 text-3xl font-bold">{overview?.system.totalAuditLogs ?? 0}</p>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3.5 text-sm text-[var(--color-danger-text)]">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-[var(--color-success-border)] bg-[var(--color-success-bg)] p-3.5 text-sm text-[var(--color-success-text)]">
          {success}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['staff', 'Enterprise Staff & RBAC Permissions'],
            ['delivery', 'Global Delivery Pricing & Fleet'],
            ['security', 'Security Center & Threats'],
            ['audit', 'Immutable Audit Trail'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded-full px-4 py-2 text-xs font-semibold ${tab === k ? 'btn-primary' : 'btn-soft'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'staff' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="market-card p-6">
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-[var(--color-primary)]" />
              <h2 className="font-serif-display text-lg font-bold">Provision Enterprise Admin Staff</h2>
            </div>

            <form noValidate onSubmit={handleCreateAdmin} className="mt-4 space-y-3">
              {formError && (
                <div className="rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3 text-xs font-medium text-[var(--color-danger-text)]">
                  {formError}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => {
                    setFormError('');
                    setName(e.target.value);
                  }}
                  placeholder="Full Name (min 2 chars)"
                  className="market-input rounded-xl px-3.5 py-2 text-sm"
                />
                <select
                  value={roleTitle}
                  onChange={(e) => applyPreset(e.target.value)}
                  className="market-input rounded-xl px-3.5 py-2 text-sm font-semibold"
                >
                  {Object.keys(security.rolePresets).length > 0 ? (
                    Object.keys(security.rolePresets).map((presetName) => (
                      <option key={presetName} value={presetName}>
                        Role Preset: {presetName}
                      </option>
                    ))
                  ) : (
                    <option value="Admin">Role Preset: Admin</option>
                  )}
                </select>
              </div>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => {
                  setFormError('');
                  setEmail(e.target.value);
                }}
                placeholder="staff@swayysl.in"
                className="market-input w-full rounded-xl px-3.5 py-2 text-sm"
              />
              <div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => {
                      setFormError('');
                      setPassword(e.target.value);
                    }}
                    placeholder="Strong Password (e.g. Admin@123)"
                    className="market-input w-full rounded-xl py-2 pl-3.5 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {passwordChecks.map((rule) => (
                    <span
                      key={rule.label}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                        rule.met
                          ? 'border-[var(--color-success-border)] bg-[var(--color-success-bg)] text-[var(--color-success-text)]'
                          : 'border-[var(--color-border)] bg-[var(--color-surface-input)] text-[var(--color-text-muted)]'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {rule.label}
                    </span>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                  Granular Permissions ({selectedPerms.length} selected)
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {ALL_PERMISSIONS.map((perm) => (
                    <label
                      key={perm}
                      className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-input)] px-2.5 py-1.5 text-[11px]"
                    >
                      <input
                        type="checkbox"
                        checked={selectedPerms.includes(perm)}
                        onChange={() => togglePerm(perm)}
                      />
                      <span className="truncate">{perm}</span>
                    </label>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={creating || selectedPerms.length === 0}
                className="btn-primary w-full rounded-full py-2.5 text-sm font-semibold disabled:opacity-60"
              >
                {creating ? 'Provisioning Account...' : 'Create Staff Account'}
              </button>
            </form>
          </div>

          <div className="market-card p-6">
            <h2 className="font-serif-display text-lg font-bold">Staff &amp; Admin Directory ({admins.length})</h2>
            <div className="mt-4 space-y-3">
              {admins.length === 0 ? (
                <p className="text-sm text-[var(--color-text-muted)]">No admin staff created yet.</p>
              ) : (
                admins.map((admin) => (
                  <div
                    key={admin.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-input)] p-3.5"
                  >
                    <div>
                      <p className="text-sm font-bold">
                        {admin.name}{' '}
                        <span className="rounded bg-[var(--color-surface-soft)] px-2 py-0.5 text-[10px] text-[var(--color-primary)]">
                          {admin.roleTitle || 'Admin'}
                        </span>
                      </p>
                      <p className="text-xs text-[var(--color-text-muted)]">{admin.email}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {admin.permissions.map((perm) => (
                          <span key={perm} className="rounded-full bg-[var(--color-surface-soft)] px-2 py-0.5 text-[10px] font-semibold">
                            {perm}
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleAdminStatus(admin)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                        admin.isActive
                          ? 'border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]'
                          : 'border border-[var(--color-success-border)] bg-[var(--color-success-bg)] text-[var(--color-success-text)]'
                      }`}
                    >
                      {admin.isActive ? 'Suspend' : 'Activate'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'delivery' && !deliveryPricing && (
        <div className="market-card p-6 space-y-3 text-xs">
          <p className="font-bold text-red-600">
            {deliveryLoadError || 'Delivery pricing configuration unavailable.'}
          </p>
          <button
            type="button"
            onClick={loadAll}
            className="btn-soft rounded-full px-4 py-1.5 font-semibold"
          >
            Retry Loading Delivery Pricing
          </button>
        </div>
      )}

      {tab === 'delivery' && deliveryPricing && (
        <div className="market-card p-6 space-y-5 text-xs">
          <div className="flex items-center gap-2">
            <Truck className="h-5 w-5 text-orange-600" />
            <div>
              <h2 className="font-serif-display text-lg font-bold">
                Platform-Wide Delivery Pricing &amp; Commission Rules
              </h2>
              <p className="text-[var(--color-text-muted)]">
                Configure global serviceable cities, platform delivery commission, taxes, COD rules, and fleet tariffs.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              Serviceable Cities (comma-separated)
              <input
                value={deliveryCitiesText}
                onChange={(e) => setDeliveryCitiesText(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
              />
            </label>
            <label className="block">
              Platform Delivery Commission (0.15 = 15%)
              <input
                type="number"
                step="0.01"
                value={deliveryPricing.platformDeliveryFeeRate}
                onChange={(e) =>
                  setDeliveryPricing((p) =>
                    p ? { ...p, platformDeliveryFeeRate: Number(e.target.value) } : p
                  )
                }
                className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
              />
            </label>
            <label className="block">
              Global Tax Rate (0.05 = 5%)
              <input
                type="number"
                step="0.01"
                value={deliveryPricing.taxRate}
                onChange={(e) =>
                  setDeliveryPricing((p) => (p ? { ...p, taxRate: Number(e.target.value) } : p))
                }
                className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
              />
            </label>
            <label className="block">
              Max Distance KM
              <input
                type="number"
                value={deliveryPricing.maxServiceDistanceKm ?? deliveryPricing.maxDistanceKm ?? 150}
                onChange={(e) =>
                  setDeliveryPricing((p) =>
                    p
                      ? {
                          ...p,
                          maxServiceDistanceKm: Number(e.target.value),
                          maxDistanceKm: Number(e.target.value),
                        }
                      : p
                  )
                }
                className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
              />
            </label>
            <label className="block">
              Rider Dispatch Timeout (s)
              <input
                type="number"
                value={deliveryPricing.riderAssignmentTimeoutSeconds}
                onChange={(e) =>
                  setDeliveryPricing((p) =>
                    p ? { ...p, riderAssignmentTimeoutSeconds: Number(e.target.value) } : p
                  )
                }
                className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
              />
            </label>
            <label className="flex items-center gap-2 pt-5 font-semibold">
              <input
                type="checkbox"
                checked={deliveryPricing.allowCodDelivery}
                onChange={(e) =>
                  setDeliveryPricing((p) =>
                    p ? { ...p, allowCodDelivery: e.target.checked } : p
                  )
                }
                className="accent-orange-600"
              />
              Allow COD Delivery Bookings
            </label>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {deliveryVehicles.map((v, idx) => (
              <div key={v.type} className="rounded-xl border border-[var(--color-border)] p-3.5 space-y-2">
                <p className="font-bold">{v.name}</p>
                <div className="grid grid-cols-3 gap-2">
                  <label>
                    Base ₹
                    <input
                      type="number"
                      value={v.baseFare}
                      onChange={(e) =>
                        setDeliveryVehicles((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, baseFare: Number(e.target.value) } : item
                          )
                        )
                      }
                      className="mt-0.5 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1"
                    />
                  </label>
                  <label>
                    Per KM ₹
                    <input
                      type="number"
                      value={v.perKmRate}
                      onChange={(e) =>
                        setDeliveryVehicles((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, perKmRate: Number(e.target.value) } : item
                          )
                        )
                      }
                      className="mt-0.5 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1"
                    />
                  </label>
                  <label>
                    Max KG
                    <input
                      type="number"
                      value={v.maxWeightKg}
                      onChange={(e) =>
                        setDeliveryVehicles((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, maxWeightKg: Number(e.target.value) } : item
                          )
                        )
                      }
                      className="mt-0.5 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            disabled={savingDeliveryCfg}
            onClick={async () => {
              setSavingDeliveryCfg(true);
              setError('');
              setSuccess('');
              try {
                await deliveryApi.updateSuperAdminDeliveryPricing({
                  ...deliveryPricing,
                  maxServiceDistanceKm: Number(
                    deliveryPricing.maxServiceDistanceKm ?? deliveryPricing.maxDistanceKm ?? 150
                  ),
                  serviceableCities: deliveryCitiesText
                    .split(',')
                    .map((c) => c.trim())
                    .filter(Boolean),
                  vehicles: deliveryVehicles,
                });
                setSuccess('Global delivery pricing & fleet rules updated.');
                await loadAll();
              } catch {
                setError('Could not save Super Admin delivery pricing.');
              } finally {
                setSavingDeliveryCfg(false);
              }
            }}
            className="btn-primary rounded-full px-5 py-2 font-bold disabled:opacity-60"
          >
            {savingDeliveryCfg ? 'Saving Global Delivery Pricing...' : 'Save Global Delivery Policy'}
          </button>
        </div>
      )}

      {tab === 'security' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="market-card space-y-3 p-6 text-xs">
            <h2 className="font-serif-display flex items-center gap-2 text-lg font-bold">
              <Lock className="h-5 w-5 text-[var(--color-primary)]" /> Security &amp; High-Risk Monitoring
            </h2>
            <p className="text-[var(--color-text-muted)]">
              Suspended Accounts: <strong>{security.suspendedUsers.length}</strong> · High-Risk Sellers:{' '}
              <strong>{security.highRiskSellers.length}</strong> · Suspicious Sessions:{' '}
              <strong>{security.recentSuspiciousSessions.length}</strong>
            </p>
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {security.highRiskSellers.map((s) => (
                <div key={String(s._id)} className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-amber-950">
                  <p className="font-bold">{String(s.displayName || 'Seller')} · Risk Score: {String(s.riskScore ?? 0)}</p>
                  <p>Status: {String(s.suspensionStatus || 'ACTIVE')}</p>
                </div>
              ))}
              {security.suspendedUsers.map((u) => (
                <div key={String(u._id)} className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-red-900">
                  <p className="font-bold">{String(u.name)} ({String(u.email)}) · {String(u.role)}</p>
                  <p>Reason: {String(u.suspensionReason || 'Suspended by moderation')}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="market-card space-y-3 p-6 text-xs">
            <h2 className="font-serif-display text-lg font-bold">Sensitive Security Audit Events</h2>
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {security.securityLogs.map((l) => (
                <div key={l._id} className="rounded-xl border border-[var(--color-border)] p-2.5">
                  <p className="font-bold">{l.action} · {l.actorRole}</p>
                  <p className="text-[var(--color-text-muted)]">{new Date(l.createdAt).toLocaleString()}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="market-card p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-serif-display text-lg font-bold">Immutable Audit Logs</h2>
            <select
              value={logActionFilter}
              onChange={(e) => setLogActionFilter(e.target.value)}
              className="market-input rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <option value="ALL">All Actions</option>
              <option value="APPROVE_LISTING">APPROVE_LISTING</option>
              <option value="REJECT_LISTING">REJECT_LISTING</option>
              <option value="VERIFY_SELLER">VERIFY_SELLER</option>
              <option value="SUSPEND_SELLER">SUSPEND_SELLER</option>
              <option value="ADMIN_VIEW_CONVERSATION">ADMIN_VIEW_CONVERSATION</option>
              <option value="ADMIN_VIEW_KYC_DOCUMENT">ADMIN_VIEW_KYC_DOCUMENT</option>
              <option value="UPDATE_SYSTEM_SETTINGS">UPDATE_SYSTEM_SETTINGS</option>
              <option value="CREATE_ADMIN">CREATE_ADMIN</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-[var(--color-text-muted)]">
                  <th className="py-2 pr-4 font-semibold">Timestamp</th>
                  <th className="py-2 pr-4 font-semibold">Action</th>
                  <th className="py-2 pr-4 font-semibold">Actor</th>
                  <th className="py-2 font-semibold">Entity &amp; Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log._id} className="border-b border-[var(--color-border)]/60">
                    <td className="py-2.5 pr-4 whitespace-nowrap text-[var(--color-text-muted)]">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-4 font-semibold text-[var(--color-primary)]">{log.action}</td>
                    <td className="py-2.5 pr-4">
                      {typeof log.actorId === 'object' ? `${log.actorId.name} (${log.actorRole})` : log.actorRole}
                    </td>
                    <td className="py-2.5 text-[var(--color-text-muted)]">
                      {log.entityType} ({log.entityId || '—'})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
