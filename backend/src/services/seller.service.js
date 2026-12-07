import crypto from 'node:crypto';
import { User, USER_ROLES } from '../models/User.js';
import { Seller } from '../models/Seller.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { Conversation } from '../models/Conversation.js';
import { Order } from '../models/Order.js';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { SellerVerification } from '../models/SellerVerification.js';
import { verifyTotpCode } from '../utils/totp.js';
import {
  ensureSellerVerification,
  recordLoginSessionAndAlerts,
  revokeSellerSessionById,
} from './sellerSecurity.service.js';
import { ApiError } from '../utils/ApiError.js';
import { env, getProviderConfigStatus } from '../config/env.js';
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
} from './token.service.js';
import { disconnectUserSockets } from '../socket/index.js';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;

export function normalizePhone(rawPhone = '') {
  return rawPhone.replace(/[\s\-()]/g, '').trim();
}

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function maskBankAccountNumber(raw = '') {
  const digits = raw.replace(/\s+/g, '');
  if (!digits) return { masked: '', last4: '' };
  const last4 = digits.slice(-4);
  return {
    masked: `${'X'.repeat(Math.max(4, digits.length - 4))}${last4}`,
    last4,
  };
}

export async function ensureSellerProfileForUser(user) {
  let seller = await Seller.findOne({ userId: user._id });
  if (!seller) {
    seller = await Seller.create({
      userId: user._id,
      displayName: user.name,
      phone: user.phone || '',
      profileImage: user.profileImage || '',
      city: user.location?.city || '',
      state: user.location?.state || '',
      pincode: user.location?.pincode || '',
      emailVerified: Boolean(user.isVerified),
      memberSince: user.createdAt || new Date(),
    });
  }
  return seller;
}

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
    role: USER_ROLES.USER,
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
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);

  user.refreshTokenHash = hashToken(refreshToken);
  await user.save({ validateBeforeSave: false });

  const seller = await Seller.create({
    userId: user._id,
    displayName: payload.name,
    phone: cleanPhone,
    profileImage: payload.profileImage || '',
    city: payload.city,
    state: payload.state,
    pincode: payload.pincode,
    emailVerified: false,
    phoneVerified: false,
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

export async function onboardExistingUserAsSeller(existingUser, payload, meta = {}) {
  const user = await User.findById(existingUser._id);
  if (!user) throw new ApiError(404, 'User account not found');
  if (!user.isActive) throw new ApiError(403, 'Suspended accounts cannot activate seller profiles');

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
  await user.save({ validateBeforeSave: false });

  let seller = await Seller.findOne({ userId: user._id });
  const needsEmailOtp = !user.isVerified && !seller?.emailVerified;
  const emailOtp = needsEmailOtp ? generateSixDigitOtp() : null;

  if (!seller) {
    seller = await Seller.create({
      userId: user._id,
      displayName: user.name,
      businessName: payload.businessName || '',
      phone: cleanPhone || user.phone || '',
      profileImage: payload.profileImage || user.profileImage || '',
      city: payload.city,
      state: payload.state,
      pincode: payload.pincode,
      emailVerified: Boolean(user.isVerified),
      phoneVerified: false,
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
  } else {
    seller.phone = cleanPhone || seller.phone;
    seller.city = payload.city;
    seller.state = payload.state;
    seller.pincode = payload.pincode;
    if (payload.businessName) seller.businessName = payload.businessName;
    if (payload.profileImage) seller.profileImage = payload.profileImage;
    if (!seller.termsAcceptedAt) seller.termsAcceptedAt = new Date();
    if (emailOtp) {
      seller.emailOtpHash = hashToken(emailOtp);
      seller.emailOtpExpiresAt = new Date(Date.now() + OTP_TTL_MS);
      seller.emailOtpLastSentAt = new Date();
      seller.emailOtpAttempts = 0;
    }
    await seller.save();
  }

  await ensureSellerVerification(user._id, seller);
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
    emailVerificationRequired: needsEmailOtp,
    ...(needsEmailOtp && env.nodeEnv !== 'production' ? { devEmailOtp: emailOtp } : {}),
    providers: getProviderConfigStatus(),
  };
}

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

  const ver = await SellerVerification.findOne({ userId: user._id }).select('+twoFactorSecret');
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

  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  user.refreshTokenHash = hashToken(refreshToken);
  await user.save({ validateBeforeSave: false });

  const seller = await ensureSellerProfileForUser(user);
  const sessionDoc = await recordLoginSessionAndAlerts({
    userId: user._id,
    sellerId: seller._id,
    userAgent: meta.userAgent,
    ip: meta.ip,
    rememberMe: Boolean(rememberMe),
    isNewAccount: false,
  });

  seller.activeSessions = [
    {
      sessionId: sessionDoc.sessionId,
      device: sessionDoc.device,
      ip: sessionDoc.ip,
      rememberMe: Boolean(rememberMe),
      createdAt: new Date(),
      lastActiveAt: new Date(),
    },
    ...(seller.activeSessions || []).slice(0, 9),
  ];
  await seller.save();

  return {
    requires2fa: false,
    user: user.toPublicProfile(),
    seller: seller.toSafeProfile(user),
    accessToken,
    refreshToken,
    rememberMe: Boolean(rememberMe),
    sessionId: sessionDoc.sessionId,
  };
}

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

export async function resendSellerEmailOtp(email) {
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    throw new ApiError(404, 'Account not found for this email');
  }

  let seller = await Seller.findOne({ userId: user._id }).select('+emailOtpLastSentAt');
  if (!seller) {
    seller = await ensureSellerProfileForUser(user);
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

export async function getSellerProfile(userId) {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, 'User not found');
  const seller = await ensureSellerProfileForUser(user);
  await seller.populate('blockedUsers', 'name profileImage location.city');

  return {
    user: user.toPublicProfile(),
    seller: seller.toSafeProfile(user),
    providers: getProviderConfigStatus(),
  };
}

export async function updateSellerProfile(userId, updates) {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, 'User not found');
  const seller = await ensureSellerProfileForUser(user);

  if (updates.phone !== undefined) {
    const cleanPhone = normalizePhone(updates.phone);
    if (cleanPhone && cleanPhone !== seller.phone) {
      const dupUser = await User.findOne({ phone: cleanPhone, _id: { $ne: userId } });
      const dupSeller = await Seller.findOne({ phone: cleanPhone, userId: { $ne: userId } });
      if (dupUser || dupSeller) {
        throw new ApiError(409, 'This mobile number is already registered with another account');
      }
      seller.phone = cleanPhone;
      seller.phoneVerified = false;
      user.phone = cleanPhone;
    }
  }

  if (updates.name !== undefined) {
    seller.displayName = updates.name;
    user.name = updates.name;
  }
  if (updates.businessName !== undefined) seller.businessName = updates.businessName;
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

export async function changeSellerPassword(userId, { currentPassword, newPassword }) {
  const user = await User.findById(userId).select('+password +refreshTokenHash');
  if (!user) throw new ApiError(404, 'User not found');

  const valid = await user.comparePassword(currentPassword);
  if (!valid) {
    throw new ApiError(400, 'Current password is incorrect');
  }

  user.password = newPassword;
  user.refreshTokenHash = null;
  await user.save();
  disconnectUserSockets(user._id, 'PASSWORD_CHANGED');
  return { changed: true };
}

export async function revokeSellerSession(userId, sessionId) {
  return revokeSellerSessionById(userId, sessionId);
}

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

export async function deleteSellerAccount(userId, password) {
  const user = await User.findById(userId).select('+password +refreshTokenHash');
  if (!user) throw new ApiError(404, 'User not found');
  const valid = await user.comparePassword(password);
  if (!valid) throw new ApiError(400, 'Incorrect password');

  user.isActive = false;
  user.refreshTokenHash = null;
  await user.save({ validateBeforeSave: false });
  disconnectUserSockets(user._id, 'ACCOUNT_DELETED');
  await Listing.updateMany(
    { sellerId: userId, status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.PENDING_APPROVAL] } },
    { $set: { status: LISTING_STATUSES.INACTIVE } }
  );
  return { deleted: true };
}

export async function getSellerDashboardData(userId) {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, 'User not found');
  const seller = await ensureSellerProfileForUser(user);

  const [listings, conversations, orders, transactions] = await Promise.all([
    Listing.find({ sellerId: userId }).sort({ createdAt: -1 }),
    Conversation.find({ sellerId: userId })
      .sort({ lastMessageAt: -1 })
      .limit(5)
      .populate('buyerId', 'name profileImage location.city')
      .populate('listingId', 'title price images'),
    Order.find({ sellerId: userId })
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('buyerId', 'name location.city')
      .populate('listingId', 'title price images'),
    Transaction.find({
      sellerId: userId,
      type: TRANSACTION_TYPES.ORDER_PAYMENT,
      status: TRANSACTION_STATUSES.COMPLETED,
    }),
  ]);

  const summary = {
    totalListings: listings.length,
    totalActiveListings: listings.filter((l) => l.status === LISTING_STATUSES.ACTIVE).length,
    pendingApproval: listings.filter((l) => l.status === LISTING_STATUSES.PENDING_APPROVAL).length,
    totalViews: listings.reduce((sum, l) => sum + (l.viewsCount || 0), 0),
    totalEnquiries: listings.reduce((sum, l) => sum + (l.enquiriesCount || 0), 0),
    totalFavourites: listings.reduce((sum, l) => sum + (l.favouritesCount || 0), 0),
    soldProducts: listings.filter((l) => l.status === LISTING_STATUSES.SOLD).length,
    totalRevenue: transactions.reduce((sum, t) => sum + (t.netAmount || 0), 0),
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

  return {
    seller: seller.toSafeProfile(user),
    summary,
    recentListings: listings.slice(0, 5),
    recentEnquiries: conversations,
    recentOrders: orders,
    listingPerformance,
    monthlyCharts: buckets,
  };
}
