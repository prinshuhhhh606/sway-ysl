const rawApiBase = (import.meta.env.VITE_API_URL ?? '').trim();
const API_BASE = (
  rawApiBase || (import.meta.env.DEV ? '/api' : 'http://127.0.0.1:5000/api')
).replace(/\/+$/, '');
const BACKEND_ORIGIN = API_BASE === '/api' ? '' : API_BASE.replace(/\/api\/?$/, '');
const rawSocketBase = (import.meta.env.VITE_SOCKET_URL ?? '').trim();
const SOCKET_BASE = rawSocketBase
  ? rawSocketBase.replace(/\/+$/, '')
  : BACKEND_ORIGIN || (typeof window !== 'undefined' ? window.location.origin : '');

export function resolveMediaUrl(url?: string): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:') || url.startsWith('blob:')) {
    return url;
  }
  if (url.startsWith('/uploads/')) {
    return `${BACKEND_ORIGIN}${url}`;
  }
  return url;
}

export function getBackendOrigin(): string {
  return BACKEND_ORIGIN;
}

export function getSocketBaseUrl(): string {
  return SOCKET_BASE;
}
