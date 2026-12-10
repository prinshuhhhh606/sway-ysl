import { env } from '../config/env.js';

const REFRESH_COOKIE_NAME = 'refreshToken';
const REFRESH_COOKIE_PATH = '/api/auth';

// @desc    Determine if running in production HTTPS cross-site cookie environment
// @layer   Cookie Helper
// @access  Internal
// Ye helper check karta hai ki environment production hai tabhi secure + sameSite='none' cookies set hon.
export function isCrossSiteCookieEnv() {
  return (process.env.NODE_ENV || env.nodeEnv) === 'production';
}

// @desc    Build HttpOnly cookie configuration scoped to /api/auth refresh endpoint
// @layer   Cookie Helper
// @access  Internal
// Ye function cookies module ke 'getRefreshCookieOptions' operation se related hai — httpOnly, sameSite aur rememberMe expiry (7d/30d) options return karta hai.
export function getRefreshCookieOptions({ rememberMe = false, includeMaxAge = true } = {}) {
  const isProd = isCrossSiteCookieEnv();
  const options = {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: REFRESH_COOKIE_PATH,
  };

  if (includeMaxAge) {
    options.maxAge = (rememberMe ? 30 : 7) * 24 * 60 * 60 * 1000;
  }

  return options;
}

// @desc    Attach rotating refreshToken HttpOnly cookie to Express response
// @layer   Cookie Helper
// @access  Internal
// Ye helper user login ya token rotation ke baad refreshToken cookie browser mein set karta hai.
export function setRefreshCookie(res, token, options = {}) {
  res.cookie(REFRESH_COOKIE_NAME, token, getRefreshCookieOptions(options));
}

// @desc    Expire and remove refreshToken cookie on logout or session revocation
// @layer   Cookie Helper
// @access  Internal
// Ye helper logout ke waqt refreshToken cookie ko safely clear karta hai.
export function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions({ includeMaxAge: false }));
}
