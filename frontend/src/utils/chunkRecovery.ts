const CHUNK_RELOAD_STORAGE_KEY = 'swayysl_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

let globalListenerRegistered = false;

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const text =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : String(error);
  const lower = text.toLowerCase();

  return (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('failed to load module script') ||
    lower.includes('error loading dynamically imported module') ||
    lower.includes('unable to preload css') ||
    lower.includes('chunkloaderror') ||
    lower.includes('loading chunk') ||
    lower.includes('loading css chunk') ||
    lower.includes('expected a javascript-or-wasm module script') ||
    lower.includes('mime type of "text/html"')
  );
}

export function clearChunkReloadCooldown(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(CHUNK_RELOAD_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function attemptChunkRecoveryReload(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  try {
    const now = Date.now();
    const lastAttemptRaw = window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const lastAttempt = lastAttemptRaw ? Number(lastAttemptRaw) : 0;
    if (Number.isFinite(lastAttempt) && lastAttempt > 0 && now - lastAttempt < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

export async function importWithChunkRecovery<T>(loader: () => Promise<T>): Promise<T> {
  try {
    return await loader();
  } catch (error) {
    if (isChunkLoadError(error) && attemptChunkRecoveryReload()) {
      return new Promise<T>(() => {});
    }
    throw error;
  }
}

export function registerGlobalChunkRecovery(): void {
  if (typeof window === 'undefined' || globalListenerRegistered) return;
  globalListenerRegistered = true;

  window.addEventListener('vite:preloadError', (event) => {
    if (attemptChunkRecoveryReload()) {
      event.preventDefault();
    }
  });
}
