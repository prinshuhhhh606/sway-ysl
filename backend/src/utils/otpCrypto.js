import crypto from 'node:crypto';
import { env } from '../config/env.js';

// Ye utility module 6-digit pickup/delivery OTPs ko securely generate, HMAC-hash, AES-encrypt aur constant-time verify karne ke liye hai.
function getOtpKey() {
  const baseSecret = env.jwtSecret || env.razorpayKeySecret || 'swayysl-otp-fallback-key';
  return crypto.createHash('sha256').update(String(baseSecret)).digest();
}

export function generateNumericOtp(digits = 6) {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return String(crypto.randomInt(min, max));
}

export function hashOtp(otp = '') {
  return crypto
    .createHmac('sha256', getOtpKey())
    .update(String(otp).trim())
    .digest('hex');
}

export function verifyOtpHash(plainOtp = '', expectedHash = '') {
  if (!plainOtp || !expectedHash) return false;
  const candidate = hashOtp(plainOtp);
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(String(expectedHash), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function encryptOtpForHolder(otp = '') {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getOtpKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(otp), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptOtpForHolder(payload = '') {
  if (!payload || !payload.includes(':')) return '';
  try {
    const [ivHex, tagHex, encHex] = payload.split(':');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getOtpKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}
