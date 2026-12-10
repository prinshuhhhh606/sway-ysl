const REDACTED_KEYS = new Set([
  'password',
  'token',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'jwt',
  'secret',
  'resettoken',
  'otp',
  'emailotp',
  'phoneotp',
  'razorpaykeysecret',
  'razorpay_signature',
  'accountnumber',
]);

// @desc    Recursively mask sensitive credential keys (passwords, JWTs, OTPs, Razorpay secrets) before logging
// @layer   Logger Security Helper
// @access  Internal
// Ye function logger module ke 'redact' operation se related hai — logs mein galti se passwords, tokens ya API secrets print hone se rokta hai.
function redact(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(redact);

  const output = {};
  for (const [k, v] of Object.entries(value)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) {
      output[k] = '[REDACTED]';
    } else if (typeof v === 'object' && v !== null) {
      output[k] = redact(v);
    } else {
      output[k] = v;
    }
  }
  return output;
}

// @desc    Emit structured JSON log lines to stdout/stderr with automatic redaction (silencing info in tests)
// @layer   Logger Helper
// @access  Internal
// Ye function timestamped structured JSON log format karke console par print karta hai.
function log(level, message, meta = {}) {
  if (process.env.NODE_ENV === 'test' && level === 'info') return;
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(Object.keys(meta).length ? { meta: redact(meta) } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

// @desc    Structured application logger facade with info, warn, and error methods
// @layer   Config
// @access  Internal
// Ye logger object safe redacted logging ke liye info/warn/error helpers provide karta hai.
export const logger = {
  // @desc    Log informational server telemetry
  // @layer   Logger Method
  // @access  Internal
  // Ye method standard operational events log karta hai.
  info: (message, meta) => log('info', message, meta),
  // @desc    Log recoverable warnings and rate/socket anomalies
  // @layer   Logger Method
  // @access  Internal
  // Ye method non-fatal warnings log karta hai.
  warn: (message, meta) => log('warn', message, meta),
  // @desc    Log unhandled exceptions and server failures
  // @layer   Logger Method
  // @access  Internal
  // Ye method error stack aur metadata securely log karta hai.
  error: (message, meta) => log('error', message, meta),
};
