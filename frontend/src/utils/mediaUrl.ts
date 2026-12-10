const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/+$/, '');
const BACKEND_ORIGIN = API_BASE.replace(/\/api\/?$/, '');
const SOCKET_BASE = (import.meta.env.VITE_SOCKET_URL || BACKEND_ORIGIN).replace(/\/+$/, '');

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
