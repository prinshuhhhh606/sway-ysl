const cacheStore = new Map();
const MAX_CACHE_ENTRIES = 600;

let stats = {
  hits: 0,
  misses: 0,
  invalidations: 0,
};

function pruneIfFull() {
  if (cacheStore.size < MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [k, entry] of cacheStore.entries()) {
    if (entry.expiresAt <= now) {
      cacheStore.delete(k);
    }
  }
  if (cacheStore.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cacheStore.keys().next().value;
    if (oldestKey) cacheStore.delete(oldestKey);
  }
}

export function getFastCache(key) {
  const entry = cacheStore.get(key);
  if (!entry) {
    stats.misses += 1;
    return null;
  }
  if (entry.expiresAt <= Date.now()) {
    cacheStore.delete(key);
    stats.misses += 1;
    return null;
  }
  stats.hits += 1;
  return entry.value;
}

export function setFastCache(key, value, ttlMs = 15000) {
  pruneIfFull();
  cacheStore.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

export function invalidateCacheByPrefix(prefixes = []) {
  const list = Array.isArray(prefixes) ? prefixes : [prefixes];
  let removed = 0;
  for (const key of cacheStore.keys()) {
    if (list.some((p) => key.startsWith(p))) {
      cacheStore.delete(key);
      removed += 1;
    }
  }
  if (removed > 0) stats.invalidations += removed;
}

export function clearFastCache() {
  cacheStore.clear();
  stats = { hits: 0, misses: 0, invalidations: 0 };
}

export function getFastCacheStats() {
  return {
    ...stats,
    entries: cacheStore.size,
  };
}

/**
 * High-speed Express response cache middleware for hot public GET routes.
 * Viewer-scoped (`anon` vs userId) when `perUser` is enabled so private/personalized data never leaks.
 */
export function fastPublicCache({ namespace, ttlMs = 15000, perUser = false, cacheControl, skipIf } = {}) {
  return (req, res, next) => {
    if (req.method !== 'GET') return next();
    if (req.headers['x-skip-cache'] === '1') return next();
    if (typeof skipIf === 'function' && skipIf(req)) return next();

    const viewerTag = perUser && req.user?._id ? `u:${req.user._id.toString()}` : 'anon';
    const key = `${namespace}:${viewerTag}:${req.originalUrl}`;
    const cached = getFastCache(key);

    if (cached) {
      res.setHeader('X-Cache', 'HIT');
      if (cacheControl && viewerTag === 'anon') {
        res.setHeader('Cache-Control', cacheControl);
      }
      return res.status(cached.statusCode).json(cached.payload);
    }

    res.setHeader('X-Cache', 'MISS');
    if (cacheControl && viewerTag === 'anon') {
      res.setHeader('Cache-Control', cacheControl);
    }

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        setFastCache(key, { statusCode: res.statusCode, payload: body }, ttlMs);
      }
      return originalJson(body);
    };

    return next();
  };
}

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CACHE_SAFE_POST_PATHS = new Set(['/api/listings/voice-parse', '/api/auth/login', '/api/auth/refresh']);

/**
 * Immediately clears affected in-memory read caches whenever a successful write mutation completes.
 */
export function invalidateCacheOnMutation(req, res, next) {
  if (!MUTATION_METHODS.has(req.method)) return next();
  if (CACHE_SAFE_POST_PATHS.has(req.originalUrl.split('?')[0])) return next();

  const clearMatching = () => {
    if (res.statusCode >= 200 && res.statusCode < 400) {
      const p = req.originalUrl;
      if (
        p.includes('/listings') ||
        p.includes('/orders') ||
        p.includes('/offers') ||
        p.includes('/reviews') ||
        p.includes('/admin') ||
        p.includes('/seller') ||
        p.includes('/store') ||
        p.includes('/categories') ||
        p.includes('/promotions') ||
        p.includes('/marketing')
      ) {
        invalidateCacheByPrefix([
          'listings:',
          'discover:',
          'compare:',
          'similar:',
          'categories:',
          'store:',
          'plans:',
          'public:',
        ]);
      } else if (p.includes('/customer')) {
        invalidateCacheByPrefix(['discover:', 'store:', 'listings:']);
      }
    }
  };

  const originalJson = res.json.bind(res);
  res.json = (body) => {
    clearMatching();
    return originalJson(body);
  };
  return next();
}
