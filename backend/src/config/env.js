import dotenv from 'dotenv';

dotenv.config();

const requiredInProd = ['MONGO_URI', 'JWT_SECRET', 'JWT_REFRESH_SECRET'];

if (process.env.NODE_ENV === 'production') {
  for (const key of requiredInProd) {
    if (!process.env[key]) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }
}

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/voicemarket_ai',
  jwtSecret: process.env.JWT_SECRET || 'dev_only_jwt_secret_change_in_production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '15m',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET || 'dev_only_refresh_secret_change_in_production',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  aiServiceUrl: process.env.AI_SERVICE_URL || 'http://localhost:8000',
  aiServiceSecret: process.env.AI_SERVICE_SECRET || 'dev_only_ai_service_secret',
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
};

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
