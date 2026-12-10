import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { corsOptions } from './config/cors.js';
import apiRoutes from './routes/index.js';
import { apiRateLimiter } from './middleware/rateLimit.middleware.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import { gzipJsonCompression } from './middleware/compression.middleware.js';
import { invalidateCacheOnMutation } from './utils/fastCache.js';
import { UPLOADS_DIR } from './middleware/upload.middleware.js';
import { createGridFsUploadMiddleware } from './utils/mediaStorage.js';
import { sanitizeObject } from './utils/sanitize.js';

const app = express();

// Trust the first reverse proxy (Render/Vercel/Cloudflare) for accurate req.ip, req.protocol, and rate limiting
app.set('trust proxy', 1);

// @desc    Configure Helmet HTTP security headers, CORS whitelist, rawBody capture (Razorpay webhooks), cookies, and media serving
// @layer   Express Pipeline
// @access  Public
// Ye security aur parser pipeline CORS, Helmet, raw JSON body capture (webhook signature verification ke liye) aur static/GridFS uploads setup karta hai.
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(
  express.json({
    limit: '1mb',
    // @desc    Preserve raw request buffer on req.rawBody for Razorpay webhook HMAC signature checks
    // @layer   Parser Hook
    // @access  Internal
    // Ye hook raw JSON body string preserve karta hai taaki payment webhooks ka cryptographic signature verify ho sake.
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));
app.use('/uploads', createGridFsUploadMiddleware(UPLOADS_DIR));

// @desc    Root service beacon endpoint confirming backend runtime metadata
// @route   GET /
// @access  Public
// Ye route app module ke root status check se related hai — deployment status aur health path return karta hai.
app.get('/', (_req, res) => {
  res.status(200).json({
    success: true,
    service: 'swayysl-backend',
    status: 'ok',
    environment: env.nodeEnv,
    health: '/api/health',
    timestamp: new Date().toISOString(),
  });
});

// @desc    Lightweight platform healthz endpoint for load balancers and hosting checks
// @route   GET /healthz
// @access  Public
// Ye route reverse proxy health probes ke liye 200 OK uptime status return karta hai.
app.get('/healthz', (_req, res) => {
  res.status(200).json({
    success: true,
    service: 'swayysl-backend',
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api', gzipJsonCompression);
app.use('/api', invalidateCacheOnMutation);

// Global NoSQL & prototype pollution sanitization across all JSON/query payloads
// @desc    Sanitize incoming /api request body and query params against NoSQL operator injection and prototype pollution
// @layer   Security Middleware
// @access  Public / Mixed
// Ye middleware har incoming API request ke body aur query keys se unsafe `$` operators aur prototype keys strip karta hai.
app.use('/api', (req, _res, next) => {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    req.body = sanitizeObject(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    const cleanQuery = sanitizeObject(req.query);
    for (const key of Object.keys(req.query)) {
      delete req.query[key];
    }
    Object.assign(req.query, cleanQuery);
  }
  next();
});

app.use('/api', apiRateLimiter);
app.use('/api', apiRoutes);
app.use('/api/v1', apiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
