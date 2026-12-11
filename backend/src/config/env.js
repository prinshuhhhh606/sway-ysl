import dotenv from 'dotenv';

dotenv.config();

const requiredSecrets = ['JWT_SECRET', 'JWT_REFRESH_SECRET'];
const INSECURE_PLACEHOLDER_PREFIXES = ['dev_only_', 'replace_with_'];

// @desc    Normalize base URL strings by trimming whitespace and trailing slashes
// @layer   Config Helper
// @access  Internal
// Ye helper frontend/backend base URLs se trailing slashes hatata hai.
function normalizeUrl(value = '') {
  return String(value || '')
    .trim()
    .replace(/\/+$/, '');
}

if (process.env.NODE_ENV === 'production') {
  for (const key of ['MONGO_URI']) {
    const val = String(process.env[key] || '').trim();
    if (!val) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
    if (
      (key === 'JWT_SECRET' || key === 'JWT_REFRESH_SECRET') &&
      INSECURE_PLACEHOLDER_PREFIXES.some((prefix) => val.startsWith(prefix))
    ) {
      throw new Error(`Environment variable ${key} must be replaced with a secure production secret`);
    }
  }
}

for (const key of requiredSecrets) {
  const val = String(process.env[key] || '').trim();
  if (!val || INSECURE_PLACEHOLDER_PREFIXES.some((prefix) => val.startsWith(prefix))) {
    throw new Error(`Missing or insecure environment variable: ${key}`);
  }
}

const resolvedPort = Number(process.env.PORT) || 5000;

// @desc    Centralized validated environment variables & feature/secret configuration
// @layer   Config
// @access  Internal
// Ye object backend ke sabhi env vars (DB, JWT, Razorpay, Google, AI, CORS URLs) ko safe defaults ke saath export karta hai.
export const env = {
  port: resolvedPort,
  nodeEnv: process.env.NODE_ENV || 'development',
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/voicemarket_ai',
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '15m',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET,
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  frontendUrl: normalizeUrl(process.env.FRONTEND_URL || 'http://localhost:5173'),
  frontendUrls: process.env.FRONTEND_URLS || '',
  allowVercelPreviews: process.env.ALLOW_VERCEL_PREVIEWS !== 'false',
  backendUrl: normalizeUrl(
    process.env.BACKEND_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${resolvedPort}`
  ),
  aiServiceUrl: process.env.AI_SERVICE_URL || 'http://localhost:8000',
  aiServiceSecret: process.env.AI_SERVICE_SECRET || '',
  redisUrl: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  smsProvider: process.env.SMS_PROVIDER || '',
  smtpHost: process.env.SMTP_HOST || '',
  mapsEmbedProvider: process.env.MAPS_PROVIDER || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  aiDailyLimit: Number(process.env.AI_DAILY_LIMIT) || 50,
  pushVapidPublicKey: process.env.PUSH_VAPID_PUBLIC_KEY || '',
  defaultCommissionRate: Number(process.env.DEFAULT_COMMISSION_RATE ?? 0.02),
  autoApproveListings: process.env.AUTO_APPROVE_LISTINGS === 'true',
  autoApproveSellers: process.env.AUTO_APPROVE_SELLERS === 'true',
};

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
