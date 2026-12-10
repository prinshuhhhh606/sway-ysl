import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// @desc    Generate a cryptographically random Base32 shared secret key for 2FA authenticator setup
// @layer   Security Utility
// @access  Internal
// Ye helper authenticator app (Google Authenticator / Authy) ke liye random Base32 2FA secret banata hai.
export function generateBase32Secret(byteLength = 20) {
  const bytes = crypto.randomBytes(byteLength);
  let bits = '';
  for (const b of bytes) {
    bits += b.toString(2).padStart(8, '0');
  }
  let secret = '';
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5).padEnd(5, '0');
    secret += BASE32_ALPHABET[parseInt(chunk, 2)];
  }
  return secret;
}

// @desc    Decode Base32 secret string back into raw HMAC key Buffer
// @layer   Security Utility
// @access  Internal
// Ye internal helper Base32 secret text ko RFC-compliant binary key Buffer mein decode karta hai.
function decodeBase32(secret = '') {
  const clean = secret.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = '';
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    bits += idx.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

// @desc    Compute 6-digit RFC 6238 HMAC-SHA1 TOTP code for current or adjacent 30s time step
// @layer   Security Utility
// @access  Internal
// Ye function totp module ke 'generateTotpCode' operation se related hai — 30-second window ke mutabik 6-digit TOTP OTP generate karta hai.
export function generateTotpCode(secret, stepOffset = 0, stepSeconds = 30) {
  const key = decodeBase32(secret);
  const counter = Math.floor(Date.now() / 1000 / stepSeconds) + stepOffset;
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binCode % 1000000).padStart(6, '0');
}

// @desc    Constant-time verification of a 6-digit TOTP code across [-window, +window] drift tolerance
// @layer   Security Utility
// @access  Internal
// Ye function totp module ke 'verifyTotpCode' operation se related hai — clock drift tolerance ke saath constant-time comparison se 2FA code verify karta hai.
export function verifyTotpCode(secret, candidateCode = '', window = 1) {
  const clean = String(candidateCode).trim();
  if (!/^[0-9]{6}$/.test(clean) || !secret) return false;
  for (let offset = -window; offset <= window; offset += 1) {
    const expected = generateTotpCode(secret, offset);
    if (
      expected.length === clean.length &&
      crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(clean))
    ) {
      return true;
    }
  }
  return false;
}
