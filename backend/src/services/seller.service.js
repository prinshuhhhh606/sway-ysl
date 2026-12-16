import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { getFastCache, setFastCache } from '../utils/fastCache.js';
import { ACTIVE_PANELS, SELLER_STATUSES, USER_ROLES, User } from '../models/User.js';
import {
  SELLER_APPROVAL_STATUSES,
  SELLER_BUSINESS_TYPES,
  SELLER_VERIFICATION_STATUSES,
  Seller,
} from '../models/Seller.js';
import { SellerApplication } from '../models/SellerApplication.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { Conversation } from '../models/Conversation.js';
import { Order } from '../models/Order.js';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { SellerVerification } from '../models/SellerVerification.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { createNotification } from './notification.service.js';
import { persistPrivateKycUpload } from '../middleware/upload.middleware.js';
import { verifyTotpCode } from '../utils/totp.js';
import {
  ensureSellerVerification,
  recordLoginSessionAndAlerts,
  revokeSellerSessionById,
} from './sellerSecurity.service.js';
import { ApiError } from '../utils/ApiError.js';
import { env, getProviderConfigStatus } from '../config/env.js';
import { hashToken, signAccessToken, signRefreshToken } from './token.service.js';
import { disconnectUserSockets } from '../socket/index.js';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;

// @desc    Strip formatting symbols, spaces, dashes & parentheses from raw phone strings
// @layer   Service Helper
// @access  Internal
// Ye helper phone number comparisons ke liye whitespace, hyphens aur brackets clean karta hai.
export function normalizePhone(rawPhone = '') {
  return rawPhone.replace(/[\s\-()]/g, '').trim();
}

// @desc    Generate cryptographically random 6-digit numeric verification OTP
// @layer   Service Helper
// @access  Internal
// Ye helper email/SMS OTP verification ke liye 6-digit numeric code generate karta hai.
function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

// @desc    Mask bank account digits leaving only the last 4 digits readable
// @layer   Service Security Helper
// @access  Internal
// Ye helper bank account number ko save karne se pehle last 4 digits chhodkar `X` se mask karta hai.
function maskBankAccountNumber(raw = '') {
  const digits = raw.replace(/\s+/g, '');
  if (!digits) return { masked: '', last4: '' };
  const last4 = digits.slice(-4);
  return {
    masked: `${'X'.repeat(Math.max(4, digits.length - 4))}${last4}`,
    last4,
  };
}

// @desc    Register a new unified account with pending SELLER onboarding & send 6-digit email OTP
// @layer   Service
// @access  Public
// Ye function seller service ke 'registerSeller' operation se related hai — single User doc ([BUYER, SELLER], activeRole BUYER) aur PENDING Seller profile create karta hai.
export async function registerSeller(payload, meta = {}) {
  const cleanPhone = normalizePhone(payload.phone);
  const existingEmail = await User.findOne({ email: payload.email });
  if (existingEmail) {
    throw new ApiError(409, 'An account with this email already exists');
  }

  if (cleanPhone) {
    const existingPhoneUser = await User.findOne({ phone: cleanPhone });
    const existingPhoneSeller = await Seller.findOne({ phone: cleanPhone });
    if (existingPhoneUser || existingPhoneSeller) {
      throw new ApiError(409, 'An account with this mobile number already exists');
    }
  }

  const user = await User.create({
    name: payload.name,
    email: payload.email,
    phone: cleanPhone,
    password: payload.password,
    roles: [USER_ROLES.BUYER, USER_ROLES.SELLER],
    activeRole: USER_ROLES.BUYER,
    sellerStatus: SELLER_STATUSES.PENDING_VERIFICATION,
    profileImage: payload.profileImage || '',
    location: {
      city: payload.city,
      state: payload.state,
      country: 'India',
      pincode: payload.pincode,
    },
    isVerified: false,
  });

  const emailOtp = generateSixDigitOtp();
  const sessionId = crypto.randomUUID();
  user.activePanel = ACTIVE_PANELS.CUSTOMER;
  user.activeRole = USER_ROLES.BUYER;

  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);

  user.refreshTokenHash = hashToken(refreshToken);
  await user.save({ validateBeforeSave: false });

  const resolvedBusinessName = (payload.storeName || payload.businessName || '').trim();
  const seller = await Seller.create({
    userId: user._id,
    displayName: payload.name,
    storeName: resolvedBusinessName || payload.name,
    businessName: resolvedBusinessName,
    businessEmail: (payload.businessEmail || payload.email || '').trim().toLowerCase(),
    businessPhone: normalizePhone(payload.businessPhone || '') || cleanPhone,
    businessType: payload.businessType || SELLER_BUSINESS_TYPES.INDIVIDUAL,
    businessAddress: {
      line1: payload.businessAddress?.line1 || '',
      city: payload.businessAddress?.city || payload.city,
      state: payload.businessAddress?.state || payload.state,
      pincode: payload.businessAddress?.pincode || payload.pincode,
      country: payload.businessAddress?.country || 'India',
    },
    phone: cleanPhone,
    profileImage: payload.profileImage || '',
    address: payload.businessAddress?.line1 || '',
    city: payload.city,
    state: payload.state,
    pincode: payload.pincode,
    emailVerified: false,
    phoneVerified: false,
    kycStatus: 'unverified',
    verificationStatus: SELLER_VERIFICATION_STATUSES.UNVERIFIED,
    approvalStatus: SELLER_APPROVAL_STATUSES.PENDING,
    isActive: false,
    submittedAt: new Date(),
    termsAcceptedAt: new Date(),
    emailOtpHash: hashToken(emailOtp),
    emailOtpExpiresAt: new Date(Date.now() + OTP_TTL_MS),
    emailOtpLastSentAt: new Date(),
    emailOtpAttempts: 0,
    activeSessions: [
      {
        sessionId,
        device: meta.userAgent || 'Web Browser',
        ip: meta.ip || '',
        rememberMe: false,
        createdAt: new Date(),
        lastActiveAt: new Date(),
      },
    ],
  });

  await recordLoginSessionAndAlerts({
    userId: user._id,
    sellerId: seller._id,
    userAgent: meta.userAgent,
    ip: meta.ip,
    rememberMe: false,
    isNewAccount: true,
  });

  await syncSellerApplicationFromSeller({
    user,
    seller,
    sellerType: payload.businessType || 'INDIVIDUAL',
    status: SELLER_STATUSES.PENDING_VERIFICATION,
    note: 'Registered seller profile submitted for review',
  });

  return {
    user: user.toPublicProfile(),
    seller: seller.toSafeProfile(user),
    accessToken,
    refreshToken,
    emailVerificationSent: true,
    ...(env.nodeEnv !== 'production' ? { devEmailOtp: emailOtp } : {}),
    providers: getProviderConfigStatus(),
  };
}

// @desc    Convert an existing logged-in BUYER account into pending SELLER onboarding without duplicating User doc
// @layer   Service
// @access  Private (Buyer)
// Ye function seller service ke 'onboardExistingUserAsSeller' operation se related hai — usi existing User account par PENDING Seller profile jodne ka kaam karta hai.
export async function onboardExistingUserAsSeller(existingUser, payload, meta = {}) {
  const user = await User.findById(existingUser._id);
  if (!user) throw new ApiError(404, 'User account not found');
  if (!user.isActive) throw new ApiError(403, 'Suspended accounts cannot activate seller profiles');

  const existingSeller = await Seller.findOne({ userId: user._id });
  if (existingSeller) {
    throw new ApiError(409, 'A seller profile already exists for this account');
  }

  const cleanPhone = normalizePhone(payload.phone);
  if (cleanPhone) {
    const dupUser = await User.findOne({ phone: cleanPhone, _id: { $ne: user._id } });
    const dupSeller = await Seller.findOne({ phone: cleanPhone, userId: { $ne: user._id } });
    if (dupUser || dupSeller) {
      throw new ApiError(409, 'An account with this mobile number already exists');
    }
    user.phone = cleanPhone;
  }

  user.location = {
    ...(user.location?.toObject?.() || user.location || {}),
    city: payload.city,
    state: payload.state,
    country: 'India',
    pincode: payload.pincode,
  };
  if (payload.profileImage) {
    user.profileImage = payload.profileImage;
  }
  const mergedRoles = new Set([...user.getEffectiveRoles(), USER_ROLES.BUYER, USER_ROLES.SELLER]);
  user.roles = Array.from(mergedRoles);
  user.sellerStatus = SELLER_STATUSES.PENDING_VERIFICATION;
  user.activeRole = USER_ROLES.BUYER;

  const needsEmailOtp = !user.isVerified;
  const emailOtp = needsEmailOtp ? generateSixDigitOtp() : null;
  const resolvedBusinessName = (payload.storeName || payload.businessName || '').trim();

  const seller = await Seller.create({
    userId: user._id,
    displayName: user.name,
    storeName: resolvedBusinessName || user.name,
    businessName: resolvedBusinessName,
    businessEmail: (payload.businessEmail || user.email || '').trim().toLowerCase(),
    businessPhone: normalizePhone(payload.businessPhone || '') || cleanPhone || user.phone || '',
    businessType: payload.businessType || SELLER_BUSINESS_TYPES.INDIVIDUAL,
    businessAddress: {
      line1: payload.businessAddress?.line1 || '',
      city: payload.businessAddress?.city || payload.city,
      state: payload.businessAddress?.state || payload.state,
      pincode: payload.businessAddress?.pincode || payload.pincode,
      country: payload.businessAddress?.country || 'India',
    },
    phone: cleanPhone || user.phone || '',
    profileImage: payload.profileImage || user.profileImage || '',
    address: payload.businessAddress?.line1 || '',
    city: payload.city,
    state: payload.state,
    pincode: payload.pincode,
    emailVerified: Boolean(user.isVerified),
    phoneVerified: false,
    kycStatus: 'unverified',
    verificationStatus: SELLER_VERIFICATION_STATUSES.UNVERIFIED,
    approvalStatus: SELLER_APPROVAL_STATUSES.PENDING,
    isActive: false,
    submittedAt: new Date(),
    termsAcceptedAt: new Date(),
    ...(emailOtp
      ? {
          emailOtpHash: hashToken(emailOtp),
          emailOtpExpiresAt: new Date(Date.now() + OTP_TTL_MS),
          emailOtpLastSentAt: new Date(),
          emailOtpAttempts: 0,
        }
      : {}),
    memberSince: user.createdAt || new Date(),
  });

  user.activePanel = ACTIVE_PANELS.CUSTOMER;
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user, { rememberMe: false });
  user.refreshTokenHash = hashToken(refreshToken);
  await user.save({ validateBeforeSave: false });

  await ensureSellerVerification(user._id, seller);
  await syncSellerApplicationFromSeller({
    user,
    seller,
    sellerType: payload.businessType || 'INDIVIDUAL',
    status: SELLER_STATUSES.PENDING_VERIFICATION,
    note: 'Existing customer applied for seller onboarding',
  });
  await recordLoginSessionAndAlerts({
    userId: user._id,
    sellerId: seller._id,
    userAgent: meta.userAgent,
    ip: meta.ip,
    rememberMe: false,
    isNewAccount: false,
  });

  return {
    user: user.toPublicProfile(),
    seller: seller.toSafeProfile(user),
    accessToken,
    refreshToken,
    emailVerificationRequired: needsEmailOtp,
    ...(needsEmailOtp && env.nodeEnv !== 'production' ? { devEmailOtp: emailOtp } : {}),
    providers: getProviderConfigStatus(),
  };
}

// @desc    Authenticate seller via email/phone + password (+ optional TOTP 2FA challenge) & log device session
// @layer   Service
// @access  Public
// Ye function seller service ke 'loginSeller' operation se related hai — email/mobile password check karke 2FA TOTP handle karta hai aur seller JWT tokens issue karta hai.
export async function loginSeller({ identifier, password, rememberMe = false, totpCode = '' }, meta = {}) {
  const cleanIdentifier = identifier.trim();
  const isEmail = cleanIdentifier.includes('@');
  const query = isEmail
    ? { email: cleanIdentifier.toLowerCase() }
    : { phone: normalizePhone(cleanIdentifier) };

  let user = await User.findOne(query).select('+password +refreshTokenHash');
  if (!user && !isEmail) {
    const sellerByPhone = await Seller.findOne({ phone: normalizePhone(cleanIdentifier) });
    if (sellerByPhone) {
      user = await User.findById(sellerByPhone.userId).select('+password +refreshTokenHash');
    }
  }

  if (!user) {
    throw new ApiError(401, 'Invalid email/mobile number or password');
  }

  if (!user.isActive) {
    throw new ApiError(403, 'Your account has been suspended or deactivated');
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new ApiError(401, 'Invalid email/mobile number or password');
  }

  if (!user.hasRole(USER_ROLES.SELLER)) {
    throw new ApiError(
      403,
      'This account is not registered as a Seller. Please complete seller onboarding first.'
    );
  }

  const [seller, ver] = await Promise.all([
    Seller.findOne({ userId: user._id }),
    SellerVerification.findOne({ userId: user._id }).select('+twoFactorSecret'),
  ]);
  if (!seller) {
    throw new ApiError(403, 'Seller business profile not found. Complete seller registration first.');
  }

  if (ver?.twoFactorEnabled) {
    if (!totpCode) {
      return {
        requires2fa: true,
        user: null,
        seller: null,
        accessToken: null,
        refreshToken: null,
      };
    }
    if (!verifyTotpCode(ver.twoFactorSecret, totpCode)) {
      throw new ApiError(401, 'Invalid 2FA authenticator code');
    }
  }

  const sellerApprovedAndActive =
    seller.approvalStatus === SELLER_APPROVAL_STATUSES.APPROVED &&
    seller.isActive === true &&
    seller.suspensionStatus !== 'SUSPENDED';

  if (sellerApprovedAndActive) {
    user.sellerStatus = SELLER_STATUSES.APPROVED;
    user.activeRole = USER_ROLES.SELLER;
    user.activePanel = ACTIVE_PANELS.SELLER;
  } else {
    user.activeRole = USER_ROLES.BUYER;
    user.activePanel = ACTIVE_PANELS.CUSTOMER;
  }

  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user, { rememberMe: Boolean(rememberMe) });
  user.refreshTokenHash = hashToken(refreshToken);
  user.lastLoginAt = new Date();

  const sessionId = crypto.randomUUID();
  const deviceLabel = (meta.userAgent || 'Web Browser').slice(0, 180);
  const clientIp = meta.ip || '';
  seller.activeSessions = [
    {
      sessionId,
      device: deviceLabel,
      ip: clientIp,
      rememberMe: Boolean(rememberMe),
      createdAt: new Date(),
      lastActiveAt: new Date(),
    },
    ...(seller.activeSessions || []).slice(0, 9),
  ];

  const [, , sessionDoc] = await Promise.all([
    user.save({ validateBeforeSave: false }),
    seller.save(),
    recordLoginSessionAndAlerts({
      userId: user._id,
      sellerId: seller._id,
      userAgent: meta.userAgent,
      ip: meta.ip,
      rememberMe: Boolean(rememberMe),
      isNewAccount: false,
      sessionId,
      sellerDoc: seller,
      verificationDoc: ver,
    }),
  ]);

  return {
    requires2fa: false,
    user: user.toPublicProfile(),
    seller: seller.toSafeProfile(user),
    sellerApproval: {
      approvalStatus: seller.approvalStatus,
      verificationStatus: seller.verificationStatus,
      isApproved:
        seller.approvalStatus === SELLER_APPROVAL_STATUSES.APPROVED && seller.isActive !== false,
      rejectionReason: seller.rejectionReason || '',
    },
    accessToken,
    refreshToken,
    rememberMe: Boolean(rememberMe),
    sessionId: sessionDoc.sessionId,
  };
}

// @desc    Validate 6-digit email OTP with constant-time hash comparison & lock after 5 bad tries
// @layer   Service
// @access  Public
// Ye function seller service ke 'verifySellerEmailOtp' operation se related hai — timing-safe OTP check karke User aur Seller ka emailVerified true mark karta hai.
export async function verifySellerEmailOtp({ email, otp }) {
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    throw new ApiError(404, 'Account not found for this email');
  }

  const seller = await Seller.findOne({ userId: user._id }).select(
    '+emailOtpHash +emailOtpExpiresAt +emailOtpAttempts'
  );
  if (!seller) {
    throw new ApiError(404, 'Seller profile not found');
  }

  if (seller.emailVerified) {
    return { verified: true, seller: seller.toSafeProfile(user) };
  }

  if (!seller.emailOtpHash || !seller.emailOtpExpiresAt || seller.emailOtpExpiresAt < new Date()) {
    throw new ApiError(400, 'OTP has expired. Please request a new verification OTP.');
  }

  if ((seller.emailOtpAttempts || 0) >= 5) {
    throw new ApiError(429, 'Too many invalid OTP attempts. Please request a new OTP.');
  }

  const incomingHash = hashToken(otp);
  const storedBuf = Buffer.from(seller.emailOtpHash, 'hex');
  const incomingBuf = Buffer.from(incomingHash, 'hex');
  const matched =
    storedBuf.length === incomingBuf.length && crypto.timingSafeEqual(storedBuf, incomingBuf);

  if (!matched) {
    seller.emailOtpAttempts = (seller.emailOtpAttempts || 0) + 1;
    await seller.save();
    throw new ApiError(400, 'Invalid OTP code. Please check and try again.');
  }

  seller.emailVerified = true;
  seller.emailOtpHash = null;
  seller.emailOtpExpiresAt = null;
  seller.emailOtpAttempts = 0;
  await seller.save();

  user.isVerified = true;
  await user.save({ validateBeforeSave: false });
  await SellerVerification.updateOne(
    { userId: user._id },
    { $set: { emailVerified: true } }
  );

  return {
    verified: true,
    user: user.toPublicProfile(),
    seller: seller.toSafeProfile(user),
  };
}

// @desc    Reissue email verification OTP respecting 60-second cooldown rate limit
// @layer   Service
// @access  Public
// Ye function seller service ke 'resendSellerEmailOtp' operation se related hai — 60s cooldown enforce karke naya email verification OTP generate karta hai.
export async function resendSellerEmailOtp(email) {
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    throw new ApiError(404, 'Account not found for this email');
  }

  const seller = await Seller.findOne({ userId: user._id }).select('+emailOtpLastSentAt');
  if (!seller) {
    throw new ApiError(404, 'Seller profile not found');
  }

  if (seller.emailVerified) {
    return { alreadyVerified: true, sent: false };
  }

  if (seller.emailOtpLastSentAt) {
    const elapsed = Date.now() - seller.emailOtpLastSentAt.getTime();
    if (elapsed < OTP_RESEND_COOLDOWN_MS) {
      const waitSeconds = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
      throw new ApiError(429, `Please wait ${waitSeconds}s before resending OTP`);
    }
  }

  const otp = generateSixDigitOtp();
  seller.emailOtpHash = hashToken(otp);
  seller.emailOtpExpiresAt = new Date(Date.now() + OTP_TTL_MS);
  seller.emailOtpLastSentAt = new Date();
  seller.emailOtpAttempts = 0;
  await seller.save();

  return {
    sent: true,
    cooldownSeconds: 60,
    ...(env.nodeEnv !== 'production' ? { devEmailOtp: otp } : {}),
  };
}

// @desc    Generate 6-digit SMS OTP for seller mobile verification (when SMS provider configured)
// @layer   Service
// @access  Private (Seller)
// Ye function seller service ke 'sendSellerPhoneOtp' operation se related hai — 60s cooldown ke saath mobile verification OTP generate karta hai.
export async function sendSellerPhoneOtp(userId) {
  if (!env.smsProvider) {
    throw new ApiError(400, 'SMS provider is not configured on this server');
  }

  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, 'User not found');
  const seller = await Seller.findOne({ userId }).select('+phoneOtpLastSentAt');
  if (!seller || !seller.phone) {
    throw new ApiError(400, 'Add a mobile number to your profile first');
  }

  if (seller.phoneOtpLastSentAt) {
    const elapsed = Date.now() - seller.phoneOtpLastSentAt.getTime();
    if (elapsed < OTP_RESEND_COOLDOWN_MS) {
      const waitSeconds = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
      throw new ApiError(429, `Please wait ${waitSeconds}s before resending SMS OTP`);
    }
  }

  const otp = generateSixDigitOtp();
  seller.phoneOtpHash = hashToken(otp);
  seller.phoneOtpExpiresAt = new Date(Date.now() + OTP_TTL_MS);
  seller.phoneOtpLastSentAt = new Date();
  seller.phoneOtpAttempts = 0;
  await seller.save();

  return {
    sent: true,
    cooldownSeconds: 60,
    ...(env.nodeEnv !== 'production' ? { devPhoneOtp: otp } : {}),
  };
}

// @desc    Verify seller phone verification OTP and mark phoneVerified=true
// @layer   Service
// @access  Private (Seller)
// Ye function seller service ke 'verifySellerPhoneOtp' operation se related hai — submitted SMS OTP match karke seller mobile verified mark karta hai.
export async function verifySellerPhoneOtp(userId, { otp }) {
  if (!env.smsProvider) {
    throw new ApiError(400, 'SMS provider is not configured on this server');
  }
  const user = await User.findById(userId);
  const seller = await Seller.findOne({ userId }).select(
    '+phoneOtpHash +phoneOtpExpiresAt +phoneOtpAttempts'
  );
  if (!seller || !user) throw new ApiError(404, 'Seller profile not found');

  if (!seller.phoneOtpHash || !seller.phoneOtpExpiresAt || seller.phoneOtpExpiresAt < new Date()) {
    throw new ApiError(400, 'Mobile OTP has expired');
  }

  const incomingHash = hashToken(otp);
  if (incomingHash !== seller.phoneOtpHash) {
    seller.phoneOtpAttempts = (seller.phoneOtpAttempts || 0) + 1;
    await seller.save();
    throw new ApiError(400, 'Invalid mobile OTP');
  }

  seller.phoneVerified = true;
  seller.phoneOtpHash = null;
  seller.phoneOtpExpiresAt = null;
  seller.phoneOtpAttempts = 0;
  await seller.save();

  return { verified: true, seller: seller.toSafeProfile(user) };
}

// @desc    Fetch seller safe profile merged with user account fields & provider config status
// @layer   Service
// @access  Private (Seller)
// Ye function seller service ke 'getSellerProfile' operation se related hai — masked bank details aur blocked users ke saath seller profile deta hai.
export async function getSellerProfile(userId) {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, 'User not found');
  const seller = await Seller.findOne({ userId });
  if (!seller) throw new ApiError(403, 'Seller profile required. Please register as a seller first.');
  await seller.populate('blockedUsers', 'name profileImage location.city');

  return {
    user: user.toPublicProfile(),
    seller: seller.toSafeProfile(user),
    providers: getProviderConfigStatus(),
  };
}

// @desc    Update seller business details, masked bank/UPI payout settings, privacy flags & KYC metadata (blocking privilege fields)
// @layer   Service
// @access  Private (Seller)
// Ye function seller service ke 'updateSellerProfile' operation se related hai — restricted role/approval fields block karke seller profile aur masked bank details update karta hai.
export async function updateSellerProfile(userId, updates) {
  if (
    updates.role !== undefined ||
    updates.roles !== undefined ||
    updates.approvalStatus !== undefined ||
    updates.verificationStatus !== undefined ||
    updates.isActive !== undefined ||
    updates.isVerifiedSeller !== undefined ||
    updates.businessVerified !== undefined ||
    updates.suspensionStatus !== undefined ||
    updates.resubmissionAllowed !== undefined ||
    updates.approvedBy !== undefined ||
    updates.approvedAt !== undefined ||
    updates.rejectedBy !== undefined ||
    updates.rejectedAt !== undefined ||
    updates.suspendedBy !== undefined ||
    updates.suspendedAt !== undefined
  ) {
    throw new ApiError(403, 'You cannot modify restricted role or approval fields');
  }

  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, 'User not found');
  const seller = await Seller.findOne({ userId });
  if (!seller) throw new ApiError(403, 'Seller profile required. Please register as a seller first.');

  if (updates.phone !== undefined) {
    const cleanPhone = normalizePhone(updates.phone);
    if (cleanPhone && cleanPhone !== seller.phone) {
      const dupUser = await User.findOne({ phone: cleanPhone, _id: { $ne: userId } });
      const dupSeller = await Seller.findOne({ phone: cleanPhone, userId: { $ne: userId } });
      if (dupUser || dupSeller) {
        throw new ApiError(409, 'This mobile number is already registered with another account');
      }
      seller.phone = cleanPhone;
      seller.businessPhone = cleanPhone;
      seller.phoneVerified = false;
      user.phone = cleanPhone;
    }
  }

  if (updates.name !== undefined) {
    seller.displayName = updates.name;
    user.name = updates.name;
  }
  if (updates.storeName !== undefined) seller.storeName = updates.storeName;
  if (updates.businessName !== undefined) seller.businessName = updates.businessName;
  if (updates.businessEmail !== undefined) seller.businessEmail = updates.businessEmail;
  if (updates.businessPhone !== undefined) seller.businessPhone = normalizePhone(updates.businessPhone);
  if (updates.businessType !== undefined) seller.businessType = updates.businessType;
  if (updates.businessAddress) {
    const nextAddr = {
      ...(seller.businessAddress?.toObject?.() || seller.businessAddress || {}),
      ...updates.businessAddress,
    };
    seller.businessAddress = nextAddr;
    if (updates.businessAddress.line1 !== undefined) seller.address = updates.businessAddress.line1;
    if (updates.businessAddress.city !== undefined) seller.city = updates.businessAddress.city;
    if (updates.businessAddress.state !== undefined) seller.state = updates.businessAddress.state;
    if (updates.businessAddress.pincode !== undefined) seller.pincode = updates.businessAddress.pincode;
  }
  if (updates.gstNumber !== undefined) seller.gstNumber = updates.gstNumber;
  if (updates.about !== undefined) seller.about = updates.about;
  if (updates.address !== undefined) seller.address = updates.address;
  if (updates.city !== undefined) {
    seller.city = updates.city;
    user.location = { ...(user.location?.toObject?.() || user.location || {}), city: updates.city };
  }
  if (updates.state !== undefined) {
    seller.state = updates.state;
    user.location = { ...(user.location?.toObject?.() || user.location || {}), state: updates.state };
  }
  if (updates.pincode !== undefined) {
    seller.pincode = updates.pincode;
    user.location = { ...(user.location?.toObject?.() || user.location || {}), pincode: updates.pincode };
  }
  if (updates.profileImage !== undefined) {
    seller.profileImage = updates.profileImage;
    user.profileImage = updates.profileImage;
  }

  if (updates.bankDetails) {
    const current = seller.bankDetails?.toObject?.() || seller.bankDetails || {};
    const { accountNumber, ...restBank } = updates.bankDetails;
    let maskedUpdate = {};
    if (accountNumber) {
      const { masked, last4 } = maskBankAccountNumber(accountNumber);
      maskedUpdate = { accountNumberMasked: masked, accountLast4: last4 };
    }
    seller.bankDetails = { ...current, ...restBank, ...maskedUpdate };
  }

  if (updates.emailPreferences) {
    seller.emailPreferences = {
      ...(seller.emailPreferences?.toObject?.() || seller.emailPreferences || {}),
      ...updates.emailPreferences,
    };
  }
  if (updates.notificationPreferences) {
    seller.notificationPreferences = {
      ...(seller.notificationPreferences?.toObject?.() || seller.notificationPreferences || {}),
      ...updates.notificationPreferences,
    };
  }
  if (updates.privacySettings) {
    seller.privacySettings = {
      ...(seller.privacySettings?.toObject?.() || seller.privacySettings || {}),
      ...updates.privacySettings,
    };
  }

  if (updates.kycSubmission) {
    seller.kycStatus = 'pending';
    seller.verificationStatus = SELLER_VERIFICATION_STATUSES.PENDING;
    if (
      seller.approvalStatus === SELLER_APPROVAL_STATUSES.PENDING ||
      seller.approvalStatus === SELLER_APPROVAL_STATUSES.REJECTED
    ) {
      seller.approvalStatus = SELLER_APPROVAL_STATUSES.UNDER_REVIEW;
      seller.rejectionReason = '';
    }
    seller.kycDocumentType = updates.kycSubmission.documentType;
    seller.kycDocumentLast4 = updates.kycSubmission.documentNumber.slice(-4);
    seller.kycSubmittedAt = new Date();
  }

  await Promise.all([user.save({ validateBeforeSave: false }), seller.save()]);

  return {
    user: user.toPublicProfile(),
    seller: seller.toSafeProfile(user),
  };
}

// @desc    Allow rejected seller (when resubmissionAllowed) to revise details and re-enter PENDING review queue
// @layer   Service
// @access  Private (Rejected Seller)
// Ye function seller service ke 'resubmitSellerApplication' operation se related hai — rejected seller profile ko updates ke saath admin review ke liye resubmit karta hai.
export async function resubmitSellerApplication(userId, updates = {}) {
  const seller = await Seller.findOne({ userId });
  if (!seller) {
    throw new ApiError(403, 'Seller profile required. Please register as a seller first.');
  }
  if (
    seller.suspensionStatus === 'SUSPENDED' ||
    seller.approvalStatus === SELLER_APPROVAL_STATUSES.SUSPENDED
  ) {
    throw new ApiError(403, 'Suspended seller accounts must submit an appeal to Admin.');
  }
  if (seller.approvalStatus !== SELLER_APPROVAL_STATUSES.REJECTED) {
    throw new ApiError(
      400,
      `Application can only be resubmitted after rejection (current status: ${seller.approvalStatus})`
    );
  }
  if (seller.resubmissionAllowed === false) {
    throw new ApiError(403, 'Resubmission is disabled for this application. Contact Admin support.');
  }

  if (Object.keys(updates).length > 0) {
    await updateSellerProfile(userId, updates);
  }

  const updatedSeller = await Seller.findOne({ userId });
  const user = await User.findById(userId);
  updatedSeller.approvalStatus = SELLER_APPROVAL_STATUSES.PENDING;
  updatedSeller.verificationStatus = SELLER_VERIFICATION_STATUSES.PENDING;
  updatedSeller.isActive = false;
  updatedSeller.rejectionReason = '';
  updatedSeller.submittedAt = new Date();
  await updatedSeller.save();

  user.sellerStatus = SELLER_STATUSES.PENDING_VERIFICATION;
  user.activeRole = USER_ROLES.BUYER;
  await user.save({ validateBeforeSave: false });

  await syncSellerApplicationFromSeller({
    user,
    seller: updatedSeller,
    sellerType: updatedSeller.businessType || 'INDIVIDUAL',
    status: SELLER_STATUSES.PENDING_VERIFICATION,
    note: 'Seller resubmitted application after rejection',
    actorId: user._id,
  });

  return {
    user: user.toPublicProfile(),
    seller: updatedSeller.toSafeProfile(user),
  };
}

// @desc    Map Become a Seller type string (INDIVIDUAL/BUSINESS) onto Seller.businessType enum
// @layer   Service Helper
// @access  Internal
// Ye helper UI form sellerType string ko Seller model businessType enum mein convert karta hai.
function mapSellerTypeToBusinessType(rawSellerType = 'INDIVIDUAL') {
  const upper = String(rawSellerType || 'INDIVIDUAL').trim().toUpperCase();
  if (upper === 'BUSINESS') return SELLER_BUSINESS_TYPES.PROPRIETORSHIP;
  if (Object.values(SELLER_BUSINESS_TYPES).includes(upper)) return upper;
  return SELLER_BUSINESS_TYPES.INDIVIDUAL;
}

// @desc    Keep SellerApplication audit history & verification fields synchronized with Seller state transitions
// @layer   Service
// @access  Internal
// Ye function seller service ke 'syncSellerApplicationFromSeller' operation se related hai — KYC status, docs aur audit timeline history ko SellerApplication collection mein sync karta hai.
export async function syncSellerApplicationFromSeller({
  user,
  seller,
  sellerType = 'INDIVIDUAL',
  status = SELLER_STATUSES.PENDING_VERIFICATION,
  reason = '',
  note = '',
  actorId = null,
  identityVerification = null,
  documentEntry = null,
}) {
  if (!user || !seller) return null;
  let appDoc = await SellerApplication.findOne({ user: user._id });
  const addr = seller.businessAddress || {
    line1: seller.address || '',
    city: seller.city || '',
    state: seller.state || '',
    pincode: seller.pincode || '',
    country: 'India',
  };

  if (!appDoc) {
    appDoc = new SellerApplication({
      user: user._id,
      seller: seller._id,
      fullName: seller.displayName || user.name,
      email: seller.businessEmail || user.email,
      mobile: seller.phone || user.phone || 'Not provided',
      businessName: seller.businessName || seller.storeName || '',
      sellerType,
      address: addr,
      identityVerification: identityVerification || {
        documentType: seller.kycDocumentType || '',
        documentLast4: seller.kycDocumentLast4 || '',
        gstNumber: seller.gstNumber || '',
        notes: '',
      },
      documents: documentEntry ? [documentEntry] : [],
      termsAccepted: true,
      termsAcceptedAt: seller.termsAcceptedAt || new Date(),
      verificationStatus: status,
      rejectionReason: reason || '',
      reviewedBy: [SELLER_STATUSES.APPROVED, SELLER_STATUSES.REJECTED, SELLER_STATUSES.SUSPENDED, SELLER_STATUSES.BLOCKED].includes(status) ? actorId : null,
      reviewedAt: [SELLER_STATUSES.APPROVED, SELLER_STATUSES.REJECTED, SELLER_STATUSES.SUSPENDED, SELLER_STATUSES.BLOCKED].includes(status) ? new Date() : null,
      history: [{ status, reason, note: note || `Status set to ${status}`, actorId: actorId || user._id }],
    });
  } else {
    appDoc.seller = seller._id;
    appDoc.fullName = seller.displayName || user.name;
    appDoc.email = seller.businessEmail || user.email;
    appDoc.mobile = seller.phone || user.phone || appDoc.mobile;
    appDoc.businessName = seller.businessName || seller.storeName || '';
    if (sellerType) appDoc.sellerType = sellerType;
    appDoc.address = addr;
    if (identityVerification) {
      appDoc.identityVerification = {
        ...(appDoc.identityVerification?.toObject?.() || appDoc.identityVerification || {}),
        ...identityVerification,
      };
    }
    if (documentEntry) {
      appDoc.documents = [
        ...(appDoc.documents || []).filter((d) => d.documentType !== documentEntry.documentType),
        documentEntry,
      ];
    }
    appDoc.verificationStatus = status;
    appDoc.rejectionReason = status === SELLER_STATUSES.APPROVED ? '' : reason || appDoc.rejectionReason || '';
    if ([SELLER_STATUSES.APPROVED, SELLER_STATUSES.REJECTED, SELLER_STATUSES.SUSPENDED, SELLER_STATUSES.BLOCKED].includes(status)) {
      appDoc.reviewedBy = actorId || appDoc.reviewedBy;
      appDoc.reviewedAt = new Date();
    }
    appDoc.history.push({
      status,
      reason,
      note: note || `Status updated to ${status}`,
      actorId: actorId || user._id,
    });
  }

  await appDoc.save();
  return appDoc;
}

// @desc    Process unified buyer "Become a Seller" KYC submission with private file upload, duplicate guard & admin alert
// @layer   Service
// @access  Private (Buyer)
// Ye function seller service ke 'submitSellerApplication' operation se related hai — customer ka sellerStatus PENDING_VERIFICATION mark karke BUYER role retain karta hai jab tak Admin approve na kare.
export async function submitSellerApplication(userId, payload, file = null, meta = {}) {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, 'User account not found');
  if (!user.isActive) throw new ApiError(403, 'Suspended accounts cannot apply for seller privileges');

  const existingSeller = await Seller.findOne({ userId: user._id });
  const existingApp = await SellerApplication.findOne({ user: user._id });

  if (
    user.sellerStatus === SELLER_STATUSES.APPROVED ||
    existingSeller?.approvalStatus === SELLER_APPROVAL_STATUSES.APPROVED
  ) {
    throw new ApiError(409, 'Your account is already an approved seller');
  }

  const isAwaitingRequestedDocs =
    existingSeller?.verificationStatus === SELLER_VERIFICATION_STATUSES.DOCUMENTS_REQUIRED;

  if (
    !isAwaitingRequestedDocs &&
    (user.sellerStatus === SELLER_STATUSES.PENDING_VERIFICATION ||
      existingApp?.verificationStatus === SELLER_STATUSES.PENDING_VERIFICATION ||
      (existingSeller &&
        [SELLER_APPROVAL_STATUSES.PENDING, SELLER_APPROVAL_STATUSES.UNDER_REVIEW].includes(
          existingSeller.approvalStatus
        )))
  ) {
    throw new ApiError(409, 'A seller application is already under review for this account');
  }

  if (
    [SELLER_STATUSES.SUSPENDED, SELLER_STATUSES.BLOCKED].includes(user.sellerStatus) ||
    existingSeller?.suspensionStatus === 'SUSPENDED' ||
    existingSeller?.approvalStatus === SELLER_APPROVAL_STATUSES.SUSPENDED
  ) {
    throw new ApiError(403, 'Suspended or blocked seller accounts must submit an appeal for review');
  }

  if (existingSeller?.approvalStatus === SELLER_APPROVAL_STATUSES.REJECTED && existingSeller.resubmissionAllowed === false) {
    throw new ApiError(403, 'Resubmission is disabled for this account. Please contact Admin support.');
  }

  const cleanMobile = normalizePhone(payload.mobile || payload.phone || user.phone || '');
  if (!cleanMobile || cleanMobile.length < 10) {
    throw new ApiError(400, 'Valid 10-digit mobile number is required');
  }

  const dupUser = await User.findOne({ phone: cleanMobile, _id: { $ne: user._id } });
  const dupSeller = await Seller.findOne({ phone: cleanMobile, userId: { $ne: user._id } });
  if (dupUser || dupSeller) {
    throw new ApiError(409, 'This mobile number is already registered with another account');
  }

  let savedFile = null;
  if (file) {
    savedFile = await persistPrivateKycUpload(file);
  }

  const fullName = (payload.fullName || payload.name || user.name).trim();
  const applicantEmail = (payload.email || user.email).trim().toLowerCase();
  const businessName = (payload.businessName || payload.storeName || '').trim();
  const sellerType = payload.sellerType || 'INDIVIDUAL';
  const mappedBusinessType = mapSellerTypeToBusinessType(sellerType);
  const addressLine1 =
    typeof payload.address === 'string'
      ? payload.address.trim()
      : (payload.address?.line1 || '').trim();
  const city = payload.city.trim();
  const state = payload.state.trim();
  const pincode = payload.pincode.trim();
  const documentType = payload.documentType || 'PAN';
  const cleanDocNumber = (payload.documentNumber || '').trim();
  const docLast4 = cleanDocNumber.slice(-4);
  const gstNumber = (payload.gstNumber || '').trim().toUpperCase();

  const autoApprove = Boolean(env.autoApproveSellers);
  const nextSellerStatus = autoApprove
    ? SELLER_STATUSES.APPROVED
    : SELLER_STATUSES.PENDING_VERIFICATION;

  user.name = fullName;
  user.phone = cleanMobile;
  user.location = {
    ...(user.location?.toObject?.() || user.location || {}),
    city,
    state,
    country: 'India',
    pincode,
  };
  user.sellerStatus = nextSellerStatus;
  if (autoApprove) {
    user.roles = Array.from(new Set([...user.getEffectiveRoles(), USER_ROLES.BUYER, USER_ROLES.SELLER]));
  } else {
    // Keep existing BUYER privileges; do NOT grant SELLER role until Admin approves
    user.activeRole = USER_ROLES.BUYER;
  }

  const sellerPayload = {
    userId: user._id,
    displayName: fullName,
    storeName: businessName || fullName,
    businessName,
    businessEmail: applicantEmail,
    businessPhone: cleanMobile,
    businessType: mappedBusinessType,
    businessAddress: {
      line1: addressLine1,
      city,
      state,
      pincode,
      country: 'India',
    },
    phone: cleanMobile,
    profileImage: user.profileImage || '',
    address: addressLine1,
    city,
    state,
    pincode,
    emailVerified: Boolean(user.isVerified),
    kycStatus: autoApprove ? 'verified' : 'pending',
    verificationStatus: autoApprove
      ? SELLER_VERIFICATION_STATUSES.VERIFIED
      : SELLER_VERIFICATION_STATUSES.PENDING,
    approvalStatus: autoApprove
      ? SELLER_APPROVAL_STATUSES.APPROVED
      : SELLER_APPROVAL_STATUSES.PENDING,
    isActive: autoApprove,
    rejectionReason: '',
    submittedAt: new Date(),
    termsAcceptedAt: new Date(),
    kycDocumentType: documentType,
    kycDocumentLast4: docLast4,
    kycSubmittedAt: new Date(),
    gstNumber,
    isVerifiedSeller: autoApprove,
    businessVerified: Boolean(autoApprove && sellerType !== 'INDIVIDUAL'),
    ...(autoApprove ? { approvedAt: new Date() } : {}),
    businessDocuments: [
      {
        documentType,
        documentLast4: docLast4,
        mimeType: savedFile?.mimeType || file?.mimetype || '',
        status: autoApprove ? 'VERIFIED' : 'PENDING',
        uploadedAt: new Date(),
      },
    ],
    memberSince: user.createdAt || new Date(),
  };

  let seller;
  if (existingSeller) {
    Object.assign(existingSeller, sellerPayload);
    seller = await existingSeller.save();
  } else {
    seller = await Seller.create(sellerPayload);
  }

  const ver = await ensureSellerVerification(user._id, seller);
  ver.kycStatus = autoApprove ? 'verified' : 'pending';
  ver.kycDocumentType = documentType;
  ver.kycDocumentLast4 = docLast4;
  if (savedFile) {
    ver.kycDocumentPath = savedFile.storagePath;
    ver.kycDocumentMimeType = savedFile.mimeType;
  }
  if (gstNumber) ver.gstNumber = gstNumber;
  ver.kycRejectionReason = '';
  ver.securityEvents.unshift({
    event: 'SELLER_APPLICATION_SUBMITTED',
    severity: 'INFO',
    details: `${sellerType} seller application (${documentType} ****${docLast4}) submitted`,
  });
  await ver.save();

  await user.save({ validateBeforeSave: false });

  const documentEntry = {
    label: `${documentType} Document`,
    documentType,
    documentLast4: docLast4,
    storagePath: savedFile?.storagePath || '',
    mimeType: savedFile?.mimeType || file?.mimetype || '',
    status: autoApprove ? 'VERIFIED' : 'PENDING',
    uploadedAt: new Date(),
  };

  const application = await syncSellerApplicationFromSeller({
    user,
    seller,
    sellerType,
    status: nextSellerStatus,
    note: existingApp ? 'Seller application resubmitted via Become a Seller' : 'Seller application submitted via Become a Seller',
    actorId: user._id,
    identityVerification: {
      documentType,
      documentLast4: docLast4,
      gstNumber,
      notes: (payload.identityNotes || '').trim(),
    },
    documentEntry,
  });

  await recordLoginSessionAndAlerts({
    userId: user._id,
    sellerId: seller._id,
    userAgent: meta.userAgent,
    ip: meta.ip,
    rememberMe: false,
    isNewAccount: false,
  });

  await createNotification({
    userId: user._id,
    type: NOTIFICATION_TYPES.VERIFICATION_UPDATED,
    title: autoApprove ? 'Seller account approved!' : 'Seller application submitted',
    body: autoApprove
      ? 'Your seller account is approved. Start selling!'
      : 'Your seller application is under review. You can continue using Buyer features in the meantime.',
    link: autoApprove ? '/seller' : '/become-seller',
  });

  const admins = await User.find({
    roles: { $in: [USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN] },
    isActive: true,
  }).select('_id');
  await Promise.all(
    admins.map((adm) =>
      createNotification({
        userId: adm._id,
        type: NOTIFICATION_TYPES.VERIFICATION_UPDATED,
        title: `New seller application: ${fullName}`,
        body: `${businessName || fullName} (${sellerType}) applied for seller verification.`,
        link: `/admin/sellers/${seller._id}`,
      })
    )
  );

  const accessToken = signAccessToken(user);
  return {
    user: user.toPublicProfile(),
    seller: seller.toSafeProfile(user),
    application,
    accessToken,
  };
}

// @desc    Return current user's seller onboarding status, effective roles[], seller summary & SellerApplication details
// @layer   Service
// @access  Private (Authenticated User)
// Ye function seller service ke 'getMySellerApplication' operation se related hai — buyer ka live Become a Seller status aur admin review comments return karta hai.
export async function getMySellerApplication(userId) {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, 'User account not found');

  const [seller, application] = await Promise.all([
    Seller.findOne({ userId: user._id }),
    SellerApplication.findOne({ user: user._id }).populate('reviewedBy', 'name email'),
  ]);

  let derivedStatus = user.sellerStatus || SELLER_STATUSES.NOT_APPLIED;
  if (seller && derivedStatus === SELLER_STATUSES.NOT_APPLIED) {
    derivedStatus =
      seller.suspensionStatus === 'SUSPENDED' || seller.approvalStatus === SELLER_APPROVAL_STATUSES.SUSPENDED
        ? SELLER_STATUSES.SUSPENDED
        : seller.approvalStatus === SELLER_APPROVAL_STATUSES.APPROVED && seller.isActive !== false
          ? SELLER_STATUSES.APPROVED
          : seller.approvalStatus === SELLER_APPROVAL_STATUSES.REJECTED
            ? SELLER_STATUSES.REJECTED
            : SELLER_STATUSES.PENDING_VERIFICATION;
    user.sellerStatus = derivedStatus;
    await user.save({ validateBeforeSave: false });
  }

  return {
    sellerStatus: derivedStatus,
    activeRole: user.activeRole,
    roles: user.getEffectiveRoles(),
    seller: seller ? seller.toSafeProfile(user) : null,
    application: application || null,
  };
}

// @desc    Change authenticated seller password after validating current password and revoke sessions/sockets
// @layer   Service
// @access  Private (Seller)
// Ye function seller service ke 'changeSellerPassword' operation se related hai — password verify karke naya password save karta hai aur active sessions revoke karta hai.
export async function changeSellerPassword(userId, { currentPassword, newPassword }) {
  const user = await User.findById(userId).select('+password +refreshTokenHash');
  if (!user) throw new ApiError(404, 'User not found');

  const valid = await user.comparePassword(currentPassword);
  if (!valid) {
    throw new ApiError(400, 'Current password is incorrect');
  }

  user.password = newPassword;
  user.refreshTokenHash = null;
  user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
  await user.save();
  disconnectUserSockets(user._id, 'PASSWORD_CHANGED');
  return { changed: true };
}

// @desc    Revoke a named login session device from SellerSession store & disconnect sockets
// @layer   Service
// @access  Private (Seller)
// Ye wrapper helper chosen device session ko revoke karne ke liye sellerSecurity service call karta hai.
export async function revokeSellerSession(userId, sessionId) {
  return revokeSellerSessionById(userId, sessionId);
}

// @desc    Add or remove a user ID from Seller.blockedUsers chat prevention list
// @layer   Service
// @access  Private (Seller)
// Ye function seller service ke 'toggleBlockedUser' operation se related hai — spam ya abusive customer ko seller chat blocklist mein add/remove karta hai.
export async function toggleBlockedUser(userId, targetUserId, block = true) {
  if (userId.toString() === targetUserId.toString()) {
    throw new ApiError(400, 'You cannot block yourself');
  }
  const seller = await Seller.findOne({ userId });
  if (!seller) throw new ApiError(404, 'Seller profile not found');
  if (block) {
    if (!seller.blockedUsers.some((id) => id.toString() === targetUserId.toString())) {
      seller.blockedUsers.push(targetUserId);
    }
  } else {
    seller.blockedUsers = seller.blockedUsers.filter((id) => id.toString() !== targetUserId.toString());
  }
  await seller.save();
  await seller.populate('blockedUsers', 'name profileImage location.city');
  return { blockedUsers: seller.blockedUsers };
}

// @desc    Deactivate seller account upon password confirmation, hide active listings & disconnect live sockets
// @layer   Service
// @access  Private (Seller)
// Ye function seller service ke 'deleteSellerAccount' operation se related hai — password verify karke account deactivate aur active/pending listings INACTIVE karta hai.
export async function deleteSellerAccount(userId, password) {
  const user = await User.findById(userId).select('+password +refreshTokenHash');
  if (!user) throw new ApiError(404, 'User not found');
  const valid = await user.comparePassword(password);
  if (!valid) throw new ApiError(400, 'Incorrect password');

  user.isActive = false;
  user.refreshTokenHash = null;
  user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
  await user.save({ validateBeforeSave: false });
  disconnectUserSockets(user._id, 'ACCOUNT_DELETED');
  await Listing.updateMany(
    { sellerId: userId, status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.PENDING_APPROVAL] } },
    { $set: { status: LISTING_STATUSES.INACTIVE } }
  );
  return { deleted: true };
}

// @desc    Compile seller studio dashboard KPIs, 6-month performance charts, recent orders & enquiries
// @layer   Service
// @access  Private (Non-Restricted Seller)
// Ye function seller service ke 'getSellerDashboardData' operation se related hai — active listings, revenue, recent enquiries/orders aur 6-month chart data load karta hai.
export async function getSellerDashboardData(userId) {
  const uid = userId.toString();
  const cacheKey = `seller:dashboard:${uid}`;
  const cached = getFastCache(cacheKey);
  if (cached) return cached;

  const sellerObjectId = new mongoose.Types.ObjectId(uid);

  const [user, seller, listings, conversations, orders, revAgg] = await Promise.all([
    User.findById(userId)
      .select('name email phone location profileImage role roles activeRole activePanel sellerStatus')
      .lean(),
    Seller.findOne({ userId }),
    Listing.find({ sellerId: userId })
      .select('title category price status viewsCount enquiriesCount favouritesCount dailyStats createdAt images')
      .sort({ createdAt: -1 })
      .lean(),
    Conversation.find({ sellerId: userId })
      .select('buyerId listingId lastMessageText lastMessageAt status unreadCount')
      .sort({ lastMessageAt: -1 })
      .limit(5)
      .populate('buyerId', 'name profileImage location.city')
      .populate('listingId', 'title price images')
      .lean(),
    Order.find({ sellerId: userId })
      .select('orderNumber status paymentStatus totalAmount itemPrice buyerId listingId deliveryMethod createdAt')
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('buyerId', 'name location.city')
      .populate('listingId', 'title price images')
      .lean(),
    Transaction.aggregate([
      {
        $match: {
          sellerId: sellerObjectId,
          type: TRANSACTION_TYPES.ORDER_PAYMENT,
          status: TRANSACTION_STATUSES.COMPLETED,
        },
      },
      { $group: { _id: null, totalRevenue: { $sum: '$netAmount' } } },
    ]),
  ]);

  if (!user) throw new ApiError(404, 'User not found');
  if (!seller) throw new ApiError(403, 'Seller profile required. Please register as a seller first.');

  const totalRevenue = revAgg[0]?.totalRevenue || 0;
  let totalActiveListings = 0;
  let pendingApproval = 0;
  let totalViews = 0;
  let totalEnquiries = 0;
  let totalFavourites = 0;
  let soldProducts = 0;

  for (const l of listings) {
    if (l.status === LISTING_STATUSES.ACTIVE) totalActiveListings += 1;
    else if (l.status === LISTING_STATUSES.PENDING_APPROVAL) pendingApproval += 1;
    else if (l.status === LISTING_STATUSES.SOLD) soldProducts += 1;
    totalViews += l.viewsCount || 0;
    totalEnquiries += l.enquiriesCount || 0;
    totalFavourites += l.favouritesCount || 0;
  }

  const summary = {
    totalListings: listings.length,
    totalActiveListings,
    pendingApproval,
    totalViews,
    totalEnquiries,
    totalFavourites,
    soldProducts,
    totalRevenue,
  };

  // Build 6-month chart buckets from real listing dailyStats + conversation timestamps
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const buckets = [];
  const now = new Date();
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    buckets.push({
      key,
      month: `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`,
      views: 0,
      enquiries: 0,
    });
  }
  const bucketMap = new Map(buckets.map((b) => [b.key, b]));

  for (const listing of listings) {
    if (listing.dailyStats?.length) {
      for (const stat of listing.dailyStats) {
        const monthKey = stat.date.slice(0, 7);
        const bucket = bucketMap.get(monthKey);
        if (bucket) {
          bucket.views += stat.views || 0;
          bucket.enquiries += stat.enquiries || 0;
        }
      }
    } else {
      const monthKey = listing.createdAt.toISOString().slice(0, 7);
      const bucket = bucketMap.get(monthKey);
      if (bucket) {
        bucket.views += listing.viewsCount || 0;
        bucket.enquiries += listing.enquiriesCount || 0;
      }
    }
  }

  const listingPerformance = [...listings]
    .sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0))
    .slice(0, 5)
    .map((l) => ({
      id: l._id,
      title: l.title,
      category: l.category,
      price: l.price,
      status: l.status,
      views: l.viewsCount || 0,
      enquiries: l.enquiriesCount || 0,
      favourites: l.favouritesCount || 0,
      ctr: l.viewsCount ? Number((((l.enquiriesCount || 0) / l.viewsCount) * 100).toFixed(1)) : 0,
    }));

  const payload = {
    seller: seller.toSafeProfile(user),
    summary,
    recentListings: listings.slice(0, 5),
    recentEnquiries: conversations,
    recentOrders: orders,
    listingPerformance,
    monthlyCharts: buckets,
  };
  setFastCache(cacheKey, payload, 12000);
  return payload;
}
