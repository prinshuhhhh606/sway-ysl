import rateLimit from 'express-rate-limit';

// @desc    Strict brute-force protection limiter for login, signup, OTP & password-reset routes (30 req / 15m)
// @layer   Middleware
// @access  Public
// Ye rate limiter auth endpoints ko brute-force password/OTP guessing attacks se bachata hai.
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  // @desc    Bypass auth rate limits during automated test runs
  // @layer   Config Callback
  // @access  Internal
  // Ye callback test environment mein rate limiting disable karta hai.
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    success: false,
    statusCode: 429,
    message: 'Too many authentication attempts. Please try again later.',
  },
});

// @desc    Higher-headroom limiter for silent session refresh calls across tabs and browser reloads
// @layer   Middleware
// @access  Public
// Ye rate limiter /auth/refresh ke liye frequent page reloads aur multi-tab restores allow karta hai bina brute-force protection kam kiye.
export const refreshRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 120 : 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    success: false,
    statusCode: 429,
    message: 'Too many session refresh attempts. Please sign in again.',
  },
});

// @desc    General API abuse protection limiter allowing 300 requests per 15-minute window
// @layer   Middleware
// @access  Public
// Ye rate limiter general marketplace API routes par excess traffic throttling apply karta hai.
export const apiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  // @desc    Bypass rate limits for test suites and liveness health endpoints
  // @layer   Config Callback
  // @access  Internal
  // Ye callback health probes aur NODE_ENV=test ke liye limiter bypass karta hai.
  skip: (req) =>
    process.env.NODE_ENV === 'test' || req.path === '/health' || req.path === '/healthz',
  message: {
    success: false,
    statusCode: 429,
    message: 'Too many requests. Please slow down.',
  },
});

// @desc    Strict brute-force limiter for Delivery Pickup & Doorstep OTP verification attempts
// @layer   Middleware
// @access  Private (Participant)
// Ye rate limiter pickup aur delivery OTP verification par brute-force attempts rokta hai.
export const otpRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    success: false,
    statusCode: 429,
    message: 'Too many OTP verification attempts. Please wait before trying again.',
  },
});
