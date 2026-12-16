import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendEnvPath = path.resolve(__dirname, '../../.env');

dotenv.config();
if (fs.existsSync(backendEnvPath)) {
  dotenv.config({ path: backendEnvPath });
}

const MIN_JWT_SECRET_LENGTH = 32;
const MIN_UNIQUE_SECRET_CHARS = 6;
const INSECURE_PLACEHOLDER_PREFIXES = [
  'dev_only_',
  'replace_with_',
  'your_',
  'your-',
  'example_',
  'sample_',
  'placeholder',
  'changeme',
  'change_me',
  'default_',
];
const INSECURE_EXACT_VALUES = new Set([
  'secret',
  'jwt_secret',
  'jwt_refresh_secret',
  'jwt',
  'refresh',
  'refresh_secret',
  'access_secret',
  'password',
  'admin',
  'superadmin',
  'superadmin123',
  'test',
  'testing',
  '123456',
  '12345678',
  'qwerty',
  'changeme',
  'default',
  'null',
  'undefined',
]);
const DURATION_PATTERN = /^\d+(?:ms|s|m|h|d|w|y)?$/i;

// @desc    Normalize base URL strings by trimming whitespace and trailing slashes
// @layer   Config Helper
// @access  Internal
// Ye helper frontend/backend base URLs se trailing slashes hatata hai.
function normalizeUrl(value = '') {
  return String(value || '')
    .trim()
    .replace(/\/+$/, '');
}

// @desc    Resolve canonical secret or compatible alias and reject conflicting values
// @layer   Config Helper
// @access  Internal
// Ye helper primary env variable aur compatible alias resolve karta hai aur mismatch hone par error deta hai.
function resolveSecretWithAlias(rawEnv, primaryKey, aliasKeys = []) {
  const primaryValue = String(rawEnv[primaryKey] || '').trim();
  const aliasMatches = aliasKeys
    .map((key) => ({ key, value: String(rawEnv[key] || '').trim() }))
    .filter((entry) => Boolean(entry.value));

  for (const alias of aliasMatches) {
    if (primaryValue && alias.value !== primaryValue) {
      throw new Error(
        `Conflicting environment variables: ${primaryKey} and ${alias.key} must not differ. Set ${primaryKey} as the canonical secret.`
      );
    }
  }

  if (primaryValue) {
    return { key: primaryKey, value: primaryValue };
  }
  if (aliasMatches.length > 0) {
    return aliasMatches[0];
  }
  return { key: primaryKey, value: '' };
}

// @desc    Validate secret presence, anti-placeholder checks, minimum length & character diversity without leaking values
// @layer   Config Helper
// @access  Internal
// Ye helper JWT secret ki presence, minimum 32-char strength aur placeholder/weak values ko bina secret value log kiye validate karta hai.
function assertStrongSecret(keyName, value, nodeEnv) {
  if (!value) {
    throw new Error(
      `Missing required environment variable: ${keyName}. Set a strong random secret (at least ${MIN_JWT_SECRET_LENGTH} characters) in environment configuration.`
    );
  }

  const lower = value.toLowerCase();
  if (
    INSECURE_PLACEHOLDER_PREFIXES.some((prefix) => lower.startsWith(prefix)) ||
    INSECURE_EXACT_VALUES.has(lower) ||
    (nodeEnv === 'production' && (lower.startsWith('test_jwt_') || lower.startsWith('test_refresh_')))
  ) {
    throw new Error(
      `Insecure placeholder or default secret detected for environment variable: ${keyName}. Replace it with a freshly generated random secret.`
    );
  }

  if (value.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `Weak environment variable: ${keyName} must be at least ${MIN_JWT_SECRET_LENGTH} characters long.`
    );
  }

  if (new Set(value).size < MIN_UNIQUE_SECRET_CHARS) {
    throw new Error(
      `Weak environment variable: ${keyName} lacks character diversity. Generate a cryptographically random secret.`
    );
  }
}

// @desc    Resolve JWT lifetime string across canonical and alias keys and validate duration syntax
// @layer   Config Helper
// @access  Internal
// Ye helper token expiry interval (e.g. 15m, 7d) ko aliases ke saath resolve aur format validate karta hai.
function resolveTokenDuration(rawEnv, keys, fallbackValue) {
  for (const key of keys) {
    const val = String(rawEnv[key] || '').trim();
    if (val) {
      if (!DURATION_PATTERN.test(val)) {
        throw new Error(
          `Invalid duration format for environment variable: ${key}. Use values like 15m, 1h, or 7d.`
        );
      }
      return val;
    }
  }
  return fallbackValue;
}

// @desc    Validate environment configuration & return immutable normalized backend settings
// @layer   Config
// @access  Internal
// Ye function sabhi required env vars (MONGO_URI, JWT_SECRET, JWT_REFRESH_SECRET, expiries) ko validate karke normalized env object banata hai.
export function validateAndBuildEnv(rawEnv = process.env) {
  const nodeEnv = String(rawEnv.NODE_ENV || 'development').trim() || 'development';
  const mongoUriRaw = String(rawEnv.MONGO_URI || '').trim();

  if (nodeEnv === 'production') {
    if (!mongoUriRaw) {
      throw new Error(
        'Missing required environment variable: MONGO_URI. Configure your MongoDB connection string in Render Environment Variables.'
      );
    }
    if (
      (!mongoUriRaw.startsWith('mongodb://') && !mongoUriRaw.startsWith('mongodb+srv://')) ||
      /<(?:db_user|db_password|cluster)>/i.test(mongoUriRaw)
    ) {
      throw new Error(
        'Invalid or placeholder environment variable: MONGO_URI. Provide a live mongodb:// or mongodb+srv:// URI without placeholders.'
      );
    }
  }

  const resolvedJwt = resolveSecretWithAlias(rawEnv, 'JWT_SECRET', ['JWT_ACCESS_SECRET']);
  const resolvedRefreshJwt = resolveSecretWithAlias(rawEnv, 'JWT_REFRESH_SECRET');

  assertStrongSecret(resolvedJwt.key, resolvedJwt.value, nodeEnv);
  assertStrongSecret(resolvedRefreshJwt.key, resolvedRefreshJwt.value, nodeEnv);

  if (nodeEnv === 'production' && resolvedJwt.value === resolvedRefreshJwt.value) {
    throw new Error(
      'Insecure environment configuration: JWT_SECRET and JWT_REFRESH_SECRET must be different secrets in production.'
    );
  }

  const jwtExpiresIn = resolveTokenDuration(
    rawEnv,
    ['JWT_EXPIRES_IN', 'ACCESS_TOKEN_EXPIRES'],
    '15m'
  );
  const jwtRefreshExpiresIn = resolveTokenDuration(
    rawEnv,
    ['JWT_REFRESH_EXPIRES_IN', 'REFRESH_TOKEN_EXPIRES'],
    '7d'
  );

  const resolvedPort = Number(rawEnv.PORT) || 5000;

  return {
    port: resolvedPort,
    nodeEnv,
    mongoUri: mongoUriRaw || 'mongodb://127.0.0.1:27017/voicemarket_ai',
    jwtSecret: resolvedJwt.value,
    jwtExpiresIn,
    jwtRefreshSecret: resolvedRefreshJwt.value,
    jwtRefreshExpiresIn,
    frontendUrl: normalizeUrl(rawEnv.FRONTEND_URL || 'http://localhost:5173'),
    frontendUrls: String(rawEnv.FRONTEND_URLS || '').trim(),
    allowVercelPreviews: rawEnv.ALLOW_VERCEL_PREVIEWS !== 'false',
    backendUrl: normalizeUrl(
      rawEnv.BACKEND_URL || rawEnv.RENDER_EXTERNAL_URL || `http://localhost:${resolvedPort}`
    ),
    aiServiceUrl: String(rawEnv.AI_SERVICE_URL || 'http://localhost:8000').trim(),
    aiServiceSecret: String(rawEnv.AI_SERVICE_SECRET || '').trim(),
    redisUrl: String(rawEnv.REDIS_URL || 'redis://127.0.0.1:6379').trim(),
    razorpayKeyId: String(rawEnv.RAZORPAY_KEY_ID || '').trim(),
    razorpayKeySecret: String(rawEnv.RAZORPAY_KEY_SECRET || '').trim(),
    razorpayWebhookSecret: String(rawEnv.RAZORPAY_WEBHOOK_SECRET || '').trim(),
    razorpayVerifyFetch: rawEnv.RAZORPAY_VERIFY_FETCH !== 'false',
    googleClientId: String(rawEnv.GOOGLE_CLIENT_ID || '').trim(),
    smsProvider: String(rawEnv.SMS_PROVIDER || '').trim(),
    smtpHost: String(rawEnv.SMTP_HOST || '').trim(),
    mapsEmbedProvider: String(rawEnv.MAPS_PROVIDER || '').trim(),
    geminiApiKey: String(rawEnv.GEMINI_API_KEY || '').trim(),
    openaiApiKey: String(rawEnv.OPENAI_API_KEY || '').trim(),
    aiDailyLimit: Number(rawEnv.AI_DAILY_LIMIT) || 50,
    pushVapidPublicKey: String(rawEnv.PUSH_VAPID_PUBLIC_KEY || '').trim(),
    defaultCommissionRate: Number(rawEnv.DEFAULT_COMMISSION_RATE ?? 0.02),
    autoApproveListings: rawEnv.AUTO_APPROVE_LISTINGS === 'true',
    autoApproveSellers: rawEnv.AUTO_APPROVE_SELLERS === 'true',
  };
}

// @desc    Centralized validated environment variables & feature/secret configuration
// @layer   Config
// @access  Internal
// Ye object backend ke sabhi env vars (DB, JWT, Razorpay, Google, AI, CORS URLs) ko safe defaults ke saath export karta hai.
export const env = validateAndBuildEnv(process.env);

// @desc    Expose safe non-secret boolean flags telling frontend which optional providers are configured
// @layer   Config Helper
// @access  Public (Safe booleans only)
// Ye function config module ke 'getProviderConfigStatus' operation se related hai — bina secrets leak kiye Razorpay/Google/AI provider readiness status batata hai.
export function getProviderConfigStatus() {
  return {
    razorpayConfigured: Boolean(env.razorpayKeyId && env.razorpayKeySecret),
    googleLoginConfigured: Boolean(env.googleClientId),
    smsConfigured: Boolean(env.smsProvider),
    emailConfigured: Boolean(env.smtpHost),
    mapsConfigured: Boolean(env.mapsEmbedProvider),
    geminiConfigured: Boolean(env.geminiApiKey),
    openaiConfigured: Boolean(env.openaiApiKey),
    aiConfigured: Boolean(env.geminiApiKey || env.openaiApiKey),
    pushConfigured: Boolean(env.pushVapidPublicKey),
  };
}
