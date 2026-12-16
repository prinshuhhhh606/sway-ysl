import axios, { type AxiosRequestConfig, type AxiosResponse } from 'axios';
import type { ApiEnvelope, AuthResponseData, User } from '../types/auth.types';

const rawApiUrl = (import.meta.env.VITE_API_URL ?? '').trim();
const API_BASE_URL = (rawApiUrl || '/api').replace(/\/+$/, '');

let accessTokenMemory: string | null = null;
const SELLER_TENANT_STORAGE_KEY = 'swayysl_seller_tenant';

export function setActiveSellerTenant(tenantId: string | null) {
  if (tenantId) localStorage.setItem(SELLER_TENANT_STORAGE_KEY, tenantId);
  else localStorage.removeItem(SELLER_TENANT_STORAGE_KEY);
}

export function getActiveSellerTenant() {
  return localStorage.getItem(SELLER_TENANT_STORAGE_KEY);
}

export function setAccessToken(token: string | null) {
  if (accessTokenMemory !== token) {
    clearFrontendApiCache();
  }
  accessTokenMemory = token;
}

export function getAccessToken() {
  return accessTokenMemory;
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 25000,
  headers: {
    'Content-Type': 'application/json',
  },
});

const FAST_CACHEABLE_PREFIXES = [
  '/listings/public',
  '/listings/discover',
  '/listings/compare',
  '/delivery/vehicles',
  '/delivery/my-bookings',
  '/delivery/seller/dashboard',
  '/delivery/seller/orders',
  '/delivery-requests/my',
  '/delivery-requests/seller',
  '/categories',
  '/public/settings',
  '/public/cms',
  '/promotions/plans',
  '/store/',
  '/users/buyer-dashboard',
  '/seller/dashboard',
  '/seller/profile',
  '/seller/orders',
  '/seller/listings',
  '/seller/offers',
  '/seller/leads',
  '/seller/analytics',
  '/seller/reviews',
  '/seller/notifications',
  '/messages/conversations',
  '/offers/buyer',
  '/offers/seller',
  '/orders/buyer',
  '/orders/seller',
  '/orders/my-orders',
  '/deals/buyer',
  '/deals/seller',
  '/notifications',
  '/payments/my',
  '/reviews/my',
  '/saved-searches',
  '/customer/wishlist',
  '/customer/activity',
  '/customer/saved-searches',
  '/customer/price-alerts',
  '/customer/addresses',
  '/customer/disputes',
];

const frontendGetCache = new Map<string, { response: AxiosResponse; expiresAt: number }>();
const inflightGetRequests = new Map<string, Promise<AxiosResponse>>();
const FRONTEND_GET_TTL_MS = 25000;
const MAX_FRONTEND_CACHE_SIZE = 250;

export function clearFrontendApiCache(prefix?: string) {
  if (!prefix) {
    frontendGetCache.clear();
    return;
  }
  for (const key of frontendGetCache.keys()) {
    if (key.includes(prefix)) {
      frontendGetCache.delete(key);
    }
  }
}

function buildGetCacheKey(url: string, config?: AxiosRequestConfig): string {
  const tenant = localStorage.getItem(SELLER_TENANT_STORAGE_KEY) || '';
  const authTag = accessTokenMemory ? 'auth' : 'anon';
  const params = config?.params
    ? JSON.stringify(
        Object.keys(config.params as Record<string, unknown>)
          .sort()
          .reduce<Record<string, unknown>>((acc, k) => {
            acc[k] = (config.params as Record<string, unknown>)[k];
            return acc;
          }, {})
      )
    : '';
  return `${authTag}:${tenant}:${url}:${params}`;
}

function getSkipCacheHeaderValue(config?: AxiosRequestConfig): string {
  const headers = config?.headers as
    | (Record<string, unknown> & { get?: (name: string) => unknown })
    | undefined;
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    return String(headers.get('x-skip-cache') ?? '');
  }
  return String(headers['x-skip-cache'] ?? headers['X-Skip-Cache'] ?? '');
}

function isCacheableGet(url: string, config?: AxiosRequestConfig): boolean {
  if (config?.responseType === 'blob') return false;
  if (getSkipCacheHeaderValue(config) === '1') return false;
  return FAST_CACHEABLE_PREFIXES.some((p) => url.startsWith(p));
}

apiClient.interceptors.request.use((config) => {
  if (accessTokenMemory) {
    config.headers.Authorization = `Bearer ${accessTokenMemory}`;
  }
  const tenantId = localStorage.getItem(SELLER_TENANT_STORAGE_KEY);
  if (tenantId) {
    config.headers['x-seller-tenant'] = tenantId;
  }
  return config;
});

let refreshPromise: Promise<{ user: User; accessToken: string } | null> | null = null;
let lastCrossTabSession: { user: User; accessToken: string; at: number } | null = null;

const AUTH_BROADCAST_CHANNEL = 'swayysl-auth-panel';
const AUTH_REFRESH_LOCK_NAME = 'swayysl-auth-refresh';
const AUTH_SKIP_REFRESH_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/logout',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/seller/login',
  '/seller/register',
  '/seller/logout',
  '/seller/forgot-password',
  '/seller/reset-password',
];

export type AuthBroadcastMessage =
  | { type: 'session-updated'; user: User; accessToken: string }
  | { type: 'panel-changed'; user: User; accessToken?: string }
  | { type: 'logout' };

export function broadcastAuthState(message: AuthBroadcastMessage) {
  if (message.type === 'logout') {
    lastCrossTabSession = null;
  } else if (message.accessToken) {
    lastCrossTabSession = {
      user: message.user,
      accessToken: message.accessToken,
      at: Date.now(),
    };
  }
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
  channel.postMessage(message);
  channel.close();
}

if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
  const syncChannel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
  syncChannel.onmessage = (event: MessageEvent<AuthBroadcastMessage>) => {
    const data = event.data;
    if (!data) return;
    if (data.type === 'logout') {
      lastCrossTabSession = null;
      setAccessToken(null);
      return;
    }
    if ((data.type === 'session-updated' || data.type === 'panel-changed') && data.accessToken) {
      lastCrossTabSession = {
        user: data.user,
        accessToken: data.accessToken,
        at: Date.now(),
      };
      setAccessToken(data.accessToken);
    }
  };
}

async function runWithCrossTabRefreshLock<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(AUTH_REFRESH_LOCK_NAME, task);
  }
  return task();
}

export function refreshAuthSession(options?: {
  emitExpiredEvent?: boolean;
}): Promise<{ user: User; accessToken: string } | null> {
  if (!refreshPromise) {
    const startedAt = Date.now();
    refreshPromise = runWithCrossTabRefreshLock(async () => {
      // If another tab just rotated & broadcast a fresh session while waiting on Web Lock, adopt it cleanly.
      if (
        lastCrossTabSession &&
        lastCrossTabSession.at >= startedAt - 2000 &&
        lastCrossTabSession.accessToken
      ) {
        setAccessToken(lastCrossTabSession.accessToken);
        return {
          user: lastCrossTabSession.user,
          accessToken: lastCrossTabSession.accessToken,
        };
      }

      try {
        const res = await apiClient.post<ApiEnvelope<AuthResponseData>>('/auth/refresh');
        if (res.status === 204 || !res.data?.data?.accessToken || !res.data?.data?.user) {
          setAccessToken(null);
          if (options?.emitExpiredEvent && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('swayysl:session-expired'));
          }
          return null;
        }
        const session = {
          user: res.data.data.user,
          accessToken: res.data.data.accessToken,
        };
        setAccessToken(session.accessToken);
        broadcastAuthState({
          type: 'session-updated',
          user: session.user,
          accessToken: session.accessToken,
        });
        return session;
      } catch {
        setAccessToken(null);
        lastCrossTabSession = null;
        if (options?.emitExpiredEvent && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('swayysl:session-expired'));
        }
        return null;
      }
    }).finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

// Clear cached public reads immediately when user performs any mutation
apiClient.interceptors.response.use(
  (response) => {
    const method = (response.config.method || 'get').toLowerCase();
    const url = response.config.url || '';
    if (['post', 'put', 'patch', 'delete'].includes(method) && !url.includes('/voice-parse')) {
      clearFrontendApiCache();
    }
    return response;
  },
  async (error) => {
    const originalRequest = error.config as (AxiosRequestConfig & { _retry?: boolean }) | undefined;
    const reqMethod = (originalRequest?.method || 'get').toLowerCase();
    const reqUrl = originalRequest?.url || '';
    if (['post', 'put', 'patch', 'delete'].includes(reqMethod) && error.response?.status !== 401) {
      clearFrontendApiCache();
    }
    const shouldSkipRefresh = AUTH_SKIP_REFRESH_PATHS.some((path) => reqUrl.includes(path));

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !shouldSkipRefresh
    ) {
      originalRequest._retry = true;
      const session = await refreshAuthSession({ emitExpiredEvent: true });
      if (session?.accessToken) {
        originalRequest.headers = originalRequest.headers || {};
        (originalRequest.headers as Record<string, string>).Authorization = `Bearer ${session.accessToken}`;
        return apiClient(originalRequest);
      }
    }
    return Promise.reject(error);
  }
);

// High-speed request deduplication + micro-cache on apiClient.get
const rawGet = apiClient.get.bind(apiClient) as <T = unknown, D = unknown>(
  url: string,
  config?: AxiosRequestConfig<D>
) => Promise<AxiosResponse<T>>;

apiClient.get = (function fastDeduplicatedGet<T = unknown, D = unknown>(
  url: string,
  config?: AxiosRequestConfig<D>
): Promise<AxiosResponse<T>> {
  if (!isCacheableGet(url, config)) {
    return rawGet<T, D>(url, config);
  }

  const key = buildGetCacheKey(url, config);
  const hit = frontendGetCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return Promise.resolve(hit.response as AxiosResponse<T>);
  }

  const inflight = inflightGetRequests.get(key);
  if (inflight) {
    return inflight as Promise<AxiosResponse<T>>;
  }

  const reqPromise = rawGet<T, D>(url, config)
    .then((res) => {
      if (frontendGetCache.size >= MAX_FRONTEND_CACHE_SIZE) {
        const firstKey = frontendGetCache.keys().next().value;
        if (firstKey) frontendGetCache.delete(firstKey);
      }
      frontendGetCache.set(key, {
        response: res,
        expiresAt: Date.now() + FRONTEND_GET_TTL_MS,
      });
      return res;
    })
    .finally(() => {
      inflightGetRequests.delete(key);
    });

  inflightGetRequests.set(key, reqPromise);
  return reqPromise;
}) as typeof apiClient.get;
