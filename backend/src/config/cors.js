import { ApiError } from '../utils/ApiError.js';

export const DEFAULT_PRODUCTION_FRONTEND_URL = 'https://sway-ysl.vercel.app';
export const DEFAULT_DEV_FRONTEND_URL = 'http://localhost:5173';
export const DEFAULT_DEV_FRONTEND_URLS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];

const VERCEL_PREVIEW_ORIGIN_REGEX = /^https:\/\/sway-ysl(?:-[a-z0-9-]+)?\.vercel\.app$/i;

// @desc    Trim trailing slashes and whitespace from an origin URL
// @layer   Config Helper
// @access  Internal
// Ye helper CORS comparison ke liye origin string normalize karta hai.
export function normalizeOrigin(value = '') {
  return String(value || '')
    .trim()
    .replace(/\/+$/, '')
    .toLowerCase();
}

// @desc    Parse comma-separated CORS origins from env variable (filtering out unsafe '*' wildcards)
// @layer   Config Helper
// @access  Internal
// Ye helper FRONTEND_URL / FRONTEND_URLS csv strings ko normalized array mein split karta hai aur credentials ke saath unsafe '*' wildcard ko ignore karta hai.
function splitOrigins(rawValue = '') {
  return String(rawValue || '')
    .split(',')
    .map((entry) => normalizeOrigin(entry))
    .filter((entry) => Boolean(entry) && entry !== '*');
}

// @desc    Build allowlist of frontend origins combining env URLs and production/dev defaults
// @layer   CORS Config
// @access  Internal
// Ye function config module ke 'getAllowedOrigins' operation se related hai — allowed frontend domains ki list taiyar karta hai.
export function getAllowedOrigins() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const configured = [
    ...splitOrigins(process.env.FRONTEND_URL),
    ...splitOrigins(process.env.FRONTEND_URLS),
  ];

  const origins = new Set(configured);

  if (nodeEnv === 'production') {
    origins.add(DEFAULT_PRODUCTION_FRONTEND_URL);
  } else {
    for (const devOrigin of DEFAULT_DEV_FRONTEND_URLS) {
      origins.add(devOrigin);
    }
  }

  return Array.from(origins);
}

// @desc    Check whether request origin matches explicit allowlist or Vercel preview domain regex
// @layer   CORS Config
// @access  Internal
// Ye function config module ke 'isCorsOriginAllowed' operation se related hai — incoming Origin header whitelist aur Vercel preview regex ke against verify karta hai.
export function isCorsOriginAllowed(origin) {
  if (!origin) {
    return true;
  }

  const normalized = normalizeOrigin(origin);
  if (!normalized) {
    return false;
  }

  if (getAllowedOrigins().includes(normalized)) {
    return true;
  }

  const allowVercelPreviews = process.env.ALLOW_VERCEL_PREVIEWS !== 'false';
  if (allowVercelPreviews && VERCEL_PREVIEW_ORIGIN_REGEX.test(normalized)) {
    return true;
  }

  return false;
}

// @desc    Express CORS configuration permitting trusted frontend origins with credentials
// @layer   CORS Config
// @access  Public
// Ye corsOptions object Express aur Socket.IO ke liye CORS origin validator aur allowed headers setup karta hai.
export const corsOptions = {
  // @desc    Validate origin callback for cors middleware
  // @layer   CORS Callback
  // @access  Internal
  // Ye callback disallowed origin ko 403 CORS error aur allowed origin ko pass karta hai.
  origin(origin, callback) {
    if (isCorsOriginAllowed(origin)) {
      return callback(null, true);
    }
    return callback(new ApiError(403, `Origin ${origin} is not allowed by CORS`));
  },
  credentials: true,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Seller-Tenant', 'X-Skip-Cache'],
  maxAge: 86400,
};
