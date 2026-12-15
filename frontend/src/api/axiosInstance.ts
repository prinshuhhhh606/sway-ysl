import axios, { type AxiosRequestConfig, type AxiosResponse } from 'axios';

const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(
  /\/+$/,
  ''
);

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
  '/categories',
  '/public/settings',
  '/public/cms',
  '/promotions/plans',
  '/store/',
];

const frontendGetCache = new Map<string, { response: AxiosResponse; expiresAt: number }>();
const inflightGetRequests = new Map<string, Promise<AxiosResponse>>();
const FRONTEND_GET_TTL_MS = 12000;
const MAX_FRONTEND_CACHE_SIZE = 200;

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

function isCacheableGet(url: string, config?: AxiosRequestConfig): boolean {
  if (config?.responseType === 'blob') return false;
  const headers = config?.headers as Record<string, string> | undefined;
  if (headers?.['x-skip-cache'] === '1') return false;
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

let refreshPromise: Promise<string | null> | null = null;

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
    const originalRequest = error.config;
    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/login') &&
      !originalRequest.url?.includes('/auth/register') &&
      !originalRequest.url?.includes('/auth/refresh')
    ) {
      originalRequest._retry = true;

      if (!refreshPromise) {
        refreshPromise = apiClient
          .post('/auth/refresh')
          .then((res) => {
            const newToken = res.data?.data?.accessToken ?? null;
            setAccessToken(newToken);
            return newToken;
          })
          .catch(() => {
            setAccessToken(null);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('swayysl:session-expired'));
            }
            return null;
          })
          .finally(() => {
            refreshPromise = null;
          });
      }

      const token = await refreshPromise;
      if (token) {
        originalRequest.headers.Authorization = `Bearer ${token}`;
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
