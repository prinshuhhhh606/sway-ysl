const cacheStore = new Map();
const MAX_CACHE_ENTRIES = 600;

let stats = {
  hits: 0,
  misses: 0,
  invalidations: 0,
};

// @desc    Evict expired entries or oldest key when RAM cache reaches MAX_CACHE_ENTRIES (600)
// @layer   Cache Helper
// @access  Internal
// Ye function fastCache module ke 'pruneIfFull' operation se related hai — cache overflow se bachne ke liye expired ya purane keys evict karta hai.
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

// @desc    Read a valid non-expired value from in-memory cache and update hit/miss counters
// @layer   Cache Utility
// @access  Internal
// Ye function fastCache module ke 'getFastCache' operation se related hai — valid TTL entry milne par cached response deta hai warna miss track karta hai.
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

// @desc    Store serialized response payload in RAM cache with expiration TTL
// @layer   Cache Utility
// @access  Internal
// Ye function fastCache module ke 'setFastCache' operation se related hai — memory bounds maintain karke key ko TTL ke saath store karta hai.
export function setFastCache(key, value, ttlMs = 15000) {
  pruneIfFull();
  cacheStore.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

// @desc    Delete all cached keys matching given namespace prefixes after write mutations
// @layer   Cache Utility
// @access  Internal
// Ye function fastCache module ke 'invalidateCacheByPrefix' operation se related hai — stale read data hatane ke liye matching namespace entries purge karta hai.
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

// @desc    Flush entire in-memory cache and reset telemetry metrics
// @layer   Cache Utility
// @access  Internal
// Ye helper poora cache store reset karta hai.
export function clearFastCache() {
  cacheStore.clear();
  stats = { hits: 0, misses: 0, invalidations: 0 };
}

// @desc    Return current hit/miss/invalidation counters and live entry count
// @layer   Cache Utility
// @access  Internal
// Ye helper cache efficiency stats report karta hai.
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
// @desc    Express middleware serving cached GET JSON responses per namespace and viewer scope
// @layer   Cache Middleware
// @access  Public / Optional Auth
// Ye middleware function fastCache module ke 'fastPublicCache' operation se related hai — hot public routes ko fast RAM cache se serve karta hai (perUser isolation ke saath).
export function fastPublicCache({ namespace, ttlMs = 15000, perUser = false, cacheControl, skipIf } = {}) {
  // @desc    Cache lookup & response interceptor wrapping res.json on cache miss
  // @layer   Express Middleware Handler
  // @access  Internal
  // Ye handler GET request cache check karta hai aur miss hone par successful 2xx JSON response store karta hai.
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
    // @desc    Intercept 2xx JSON payload on cache miss and save in fast RAM store
    // @layer   Response Interceptor
    // @access  Internal
    // Ye wrapper successful 2xx response ko cache mein store karke response send karta hai.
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
// @desc    Auto-invalidate related read caches whenever POST/PUT/PATCH/DELETE mutations succeed
// @layer   Cache Middleware
// @access  Internal
// Ye middleware function fastCache module ke 'invalidateCacheOnMutation' operation se related hai — successful write operations par matching cache namespaces flush karta hai.
export function invalidateCacheOnMutation(req, res, next) {
  if (!MUTATION_METHODS.has(req.method)) return next();
  if (CACHE_SAFE_POST_PATHS.has(req.originalUrl.split('?')[0])) return next();

  // @desc    Inspect URL path and evict impacted cache prefixes on 2xx/3xx mutation status
  // @layer   Cache Helper
  // @access  Internal
  // Ye helper changed resource URL ke hisaab se related public/discovery cache namespaces invalidate karta hai.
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
        p.includes('/marketing') ||
        p.includes('/deals') ||
        p.includes('/messages') ||
        p.includes('/payments')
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
          'excluded:',
          'deliveryVehicles:',
          'seller:dashboard:',
          'seller:deliveryDash:',
        ]);
      } else if (p.includes('/customer') || p.includes('/delivery') || p.includes('/delivery-requests')) {
        invalidateCacheByPrefix([
          'discover:',
          'store:',
          'listings:',
          'excluded:',
          'deliveryVehicles:',
          'seller:dashboard:',
          'seller:deliveryDash:',
        ]);
      }
    }
  };

  const originalJson = res.json.bind(res);
  // @desc    Trigger matching cache invalidation immediately before sending mutation response
  // @layer   Response Interceptor
  // @access  Internal
  // Ye wrapper mutation response bhejne se pehle stale RAM cache entries clear karta hai.
  res.json = (body) => {
    clearMatching();
    return originalJson(body);
  };
  return next();
}
