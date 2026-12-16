import crypto from 'node:crypto';
import fs from 'node:fs';
import { SellerVerification } from '../models/SellerVerification.js';
import { SellerSession } from '../models/SellerSession.js';
import {
  SELLER_APPROVAL_STATUSES,
  SELLER_VERIFICATION_STATUSES,
  Seller,
} from '../models/Seller.js';
import { User, USER_ROLES } from '../models/User.js';
import { AdminRole } from '../models/AdminRole.js';
import { Listing } from '../models/Listing.js';
import { SellerApplication } from '../models/SellerApplication.js';
import { SupportTicket } from '../models/SupportTicket.js';
import { SellerNotificationPreference } from '../models/SellerNotificationPreference.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { ApiError } from '../utils/ApiError.js';
import { generateBase32Secret, verifyTotpCode } from '../utils/totp.js';
import {
  persistPrivateKycUpload,
  resolvePrivateUploadPath,
} from '../middleware/upload.middleware.js';
import {
  PRIVATE_UPLOAD_BUCKET,
  readUploadBufferFromGridFS,
} from '../utils/mediaStorage.js';
import { createNotification } from './notification.service.js';
import { disconnectUserSockets } from '../socket/index.js';

// @desc    Find or lazily create a SellerVerification security/KYC record synced with Seller profile
// @layer   Service
// @access  Internal
// Ye function sellerSecurity service ke 'ensureSellerVerification' operation se related hai — seller KYC aur 2FA security record fetch ya create karta hai.
export async function ensureSellerVerification(userId, sellerDoc = null) {
  let ver = await SellerVerification.findOne({ userId });
  const seller = sellerDoc || (await Seller.findOne({ userId }));
  if (!ver && seller) {
    ver = await SellerVerification.create({
      userId,
      sellerId: seller._id,
      emailVerified: Boolean(seller.emailVerified),
      phoneVerified: Boolean(seller.phoneVerified),
      businessVerified: Boolean(seller.businessVerified),
      kycStatus: seller.kycStatus || 'unverified',
      gstNumber: seller.gstNumber || '',
    });
  }
  return ver;
}

// @desc    Log authenticated device session, flag unrecognized browsers as suspicious & fire security alerts
// @layer   Service
// @access  Internal
// Ye function sellerSecurity service ke 'recordLoginSessionAndAlerts' operation se related hai — browser fingerprint check karke naye/suspicious device login par security alert bhejta hai.
export async function recordLoginSessionAndAlerts({
  userId,
  sellerId,
  userAgent = 'Web Browser',
  ip = '',
  rememberMe = false,
  isNewAccount = false,
  sessionId: providedSessionId = '',
  sellerDoc = null,
  verificationDoc = null,
}) {
  const sessionId = providedSessionId || crypto.randomUUID();
  const fingerprint = crypto
    .createHash('sha256')
    .update(`${userId}:${userAgent}`)
    .digest('hex')
    .slice(0, 16);

  const [existingSameDevice, hasPriorSession] = await Promise.all([
    SellerSession.exists({ userId, deviceFingerprint: fingerprint }),
    isNewAccount ? Promise.resolve(null) : SellerSession.exists({ userId }),
  ]);
  const isNewDevice = !isNewAccount && Boolean(hasPriorSession) && !existingSameDevice;
  const isSuspicious = Boolean(isNewDevice);

  const securityEvent = {
    event: isNewAccount ? 'SELLER_REGISTERED' : isNewDevice ? 'NEW_DEVICE_LOGIN' : 'LOGIN_SUCCESS',
    severity: isNewDevice ? 'WARNING' : 'INFO',
    ip,
    device: userAgent.slice(0, 120),
    details: isNewDevice
      ? 'Signed in from a previously unseen device/browser'
      : 'Authenticated session started',
  };

  const sessionPromise = SellerSession.create({
    userId,
    sellerId,
    sessionId,
    device: userAgent.slice(0, 180),
    deviceFingerprint: fingerprint,
    ip,
    locationHint: ip === '127.0.0.1' || ip === '::1' ? 'Local Network' : ip ? `IP ${ip}` : 'Unknown',
    isNewDevice,
    isSuspicious,
    suspiciousReason: isSuspicious ? 'New browser/device signature detected' : '',
    rememberMe,
    isActive: true,
    lastActiveAt: new Date(),
  });

  const verificationUpdatePromise = verificationDoc?._id
    ? SellerVerification.updateOne(
        { _id: verificationDoc._id },
        {
          $push: {
            securityEvents: {
              $each: [securityEvent],
              $position: 0,
              $slice: 30,
            },
          },
        }
      )
    : ensureSellerVerification(userId, sellerDoc).then((ver) => {
        if (!ver) return null;
        ver.securityEvents.unshift(securityEvent);
        ver.securityEvents = ver.securityEvents.slice(0, 30);
        return ver.save();
      });

  const alertPromise = isNewDevice
    ? createNotification({
        userId,
        type: NOTIFICATION_TYPES.SUSPICIOUS_LOGIN,
        title: 'New device login detected',
        body: `A new sign-in occurred from ${userAgent.slice(0, 60)}. Review Active Sessions if this wasn't you.`,
        link: '/seller/settings',
        metadata: { sessionId, ip },
      })
    : Promise.resolve(null);

  const [session] = await Promise.all([sessionPromise, verificationUpdatePromise, alertPromise]);
  return session;
}

// @desc    Fetch seller Security Center overview: KYC status, 2FA state, active sessions & notification prefs
// @layer   Service
// @access  Private (Seller)
// Ye function sellerSecurity service ke 'getSellerSecurityCenter' operation se related hai — active device sessions, riskScore aur 2FA status aggregate karta hai.
export async function getSellerSecurityCenter(userId) {
  const [seller, verification, sessions, notifPrefs] = await Promise.all([
    Seller.findOne({ userId }),
    ensureSellerVerification(userId),
    SellerSession.find({ userId }).sort({ createdAt: -1 }).limit(20),
    SellerNotificationPreference.findOne({ userId }),
  ]);

  return {
    verification,
    sessions,
    notificationPreferences: notifPrefs || {
      inApp: true,
      email: true,
      push: false,
      soundEnabled: true,
      categories: {
        enquiries: true,
        messages: true,
        offers: true,
        listings: true,
        orders: true,
        payments: true,
        promotions: true,
        security: true,
      },
    },
    sellerStatus: {
      suspensionStatus: verification?.suspensionStatus || seller?.suspensionStatus || 'ACTIVE',
      suspensionReason: verification?.suspensionReason || seller?.suspensionReason || '',
      riskScore: verification?.riskScore ?? seller?.riskScore ?? 0,
      appealStatus: verification?.appealStatus || 'NONE',
    },
  };
}

// @desc    Generate fresh Base32 TOTP secret and otpauth:// QR URI for 2FA setup
// @layer   Service
// @access  Private (Seller)
// Ye function sellerSecurity service ke 'setupSellerTwoFactor' operation se related hai — authenticator app pairing ke liye secret aur otpauthUrl banata hai.
export async function setupSellerTwoFactor(userId) {
  const user = await User.findById(userId).select('email');
  const ver = await ensureSellerVerification(userId);
  if (!user || !ver) throw new ApiError(404, 'Seller profile not found');

  const secret = generateBase32Secret();
  ver.twoFactorSecret = secret;
  await ver.save();

  const issuer = encodeURIComponent('SWAYYSL Seller Studio');
  const label = encodeURIComponent(`SWAYYSL:${user.email}`);
  const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}`;

  return {
    secret,
    otpauthUrl,
    alreadyEnabled: Boolean(ver.twoFactorEnabled),
  };
}

// @desc    Verify 6-digit authenticator code and activate TOTP two-factor authentication on seller account
// @layer   Service
// @access  Private (Seller)
// Ye function sellerSecurity service ke 'verifyAndEnableTwoFactor' operation se related hai — 6-digit code verify karke 2FA enable aur security log record karta hai.
export async function verifyAndEnableTwoFactor(userId, code) {
  const ver = await SellerVerification.findOne({ userId }).select('+twoFactorSecret');
  if (!ver || !ver.twoFactorSecret) {
    throw new ApiError(400, 'Initialize 2FA setup first');
  }
  if (!verifyTotpCode(ver.twoFactorSecret, code)) {
    throw new ApiError(400, 'Invalid 6-digit authenticator code');
  }

  ver.twoFactorEnabled = true;
  ver.securityEvents.unshift({
    event: 'TWO_FACTOR_ENABLED',
    severity: 'INFO',
    details: 'Two-factor authenticator verification activated',
  });
  ver.securityEvents = ver.securityEvents.slice(0, 30);
  await ver.save();

  return { twoFactorEnabled: true };
}

// @desc    Verify current password and disable TOTP two-factor authentication cleanly
// @layer   Service
// @access  Private (Seller)
// Ye function sellerSecurity service ke 'disableTwoFactor' operation se related hai — password verify karke seller 2FA off karta hai aur warning log likhta hai.
export async function disableTwoFactor(userId, password) {
  const user = await User.findById(userId).select('+password');
  if (!user) throw new ApiError(404, 'User not found');
  const ok = await user.comparePassword(password || '');
  if (!ok) throw new ApiError(400, 'Incorrect password');

  const ver = await SellerVerification.findOne({ userId }).select('+twoFactorSecret');
  if (ver) {
    ver.twoFactorEnabled = false;
    ver.twoFactorSecret = '';
    ver.securityEvents.unshift({
      event: 'TWO_FACTOR_DISABLED',
      severity: 'WARNING',
      details: 'Two-factor authentication was disabled',
    });
    await ver.save();
  }
  return { twoFactorEnabled: false };
}

// @desc    Save private KYC identity/business document file and submit Seller profile for UNDER_REVIEW
// @layer   Service
// @access  Private (Seller)
// Ye function sellerSecurity service ke 'submitPrivateKyc' operation se related hai — PAN/Aadhaar/GST file ko private storage mein upload karke KYC under review bhejta hai.
export async function submitPrivateKyc(userId, { documentType, documentNumber, gstNumber = '', file }) {
  const seller = await Seller.findOne({ userId });
  if (!seller) throw new ApiError(404, 'Seller profile not found');
  const ver = await ensureSellerVerification(userId, seller);

  const cleanDocNum = (documentNumber || '').trim();
  if (!documentType || cleanDocNum.length < 4) {
    throw new ApiError(400, 'Valid document type and ID number required');
  }

  let savedFile = null;
  if (file) {
    savedFile = await persistPrivateKycUpload(file);
  }

  seller.kycStatus = 'pending';
  seller.verificationStatus = SELLER_VERIFICATION_STATUSES.PENDING;
  if (
    seller.approvalStatus === SELLER_APPROVAL_STATUSES.PENDING ||
    seller.approvalStatus === SELLER_APPROVAL_STATUSES.REJECTED
  ) {
    seller.approvalStatus = SELLER_APPROVAL_STATUSES.UNDER_REVIEW;
    seller.rejectionReason = '';
  }
  seller.kycDocumentType = documentType;
  seller.kycDocumentLast4 = cleanDocNum.slice(-4);
  seller.kycSubmittedAt = new Date();
  if (gstNumber) seller.gstNumber = gstNumber.trim().toUpperCase();
  seller.businessDocuments = [
    ...(seller.businessDocuments || []).filter((d) => d.documentType !== documentType),
    {
      documentType,
      documentLast4: cleanDocNum.slice(-4),
      mimeType: savedFile?.mimeType || file?.mimetype || '',
      status: 'PENDING',
      uploadedAt: new Date(),
    },
  ];
  await seller.save();

  ver.kycStatus = 'pending';
  ver.kycDocumentType = documentType;
  ver.kycDocumentLast4 = cleanDocNum.slice(-4);
  if (savedFile) {
    ver.kycDocumentPath = savedFile.storagePath;
    ver.kycDocumentMimeType = savedFile.mimeType;
  }
  if (gstNumber) ver.gstNumber = gstNumber.trim().toUpperCase();
  ver.securityEvents.unshift({
    event: 'KYC_SUBMITTED',
    severity: 'INFO',
    details: `${documentType} ending in ${ver.kycDocumentLast4} submitted for verification`,
  });
  await ver.save();

  await createNotification({
    userId,
    type: NOTIFICATION_TYPES.VERIFICATION_UPDATED,
    title: 'KYC verification submitted',
    body: `Your ${documentType} document is under admin review.`,
    link: '/seller/profile',
  });

  return { seller, verification: ver };
}

// @desc    Securely read private KYC document buffer (owner or Admin/SuperAdmin only) with GridFS fallback
// @layer   Service Security
// @access  Private (Document Owner / Admin / Super Admin)
// Ye function sellerSecurity service ke 'readRestrictedKycDocument' operation se related hai — unauthorized access block karke local disk ya GridFS se confidential KYC file padhta hai.
export async function readRestrictedKycDocument(requestingUser, targetUserId) {
  const isOwner = requestingUser._id.toString() === targetUserId.toString();
  const isSuper = requestingUser.hasRole(USER_ROLES.SUPER_ADMIN);
  const isAdmin = requestingUser.hasAnyRole('ADMIN', 'SUPER_ADMIN');
  if (!isOwner && !isAdmin) {
    throw new ApiError(403, 'KYC identity documents are strictly private');
  }
  if (!isOwner && !isSuper && requestingUser.hasRole(USER_ROLES.ADMIN)) {
    const roleDoc = await AdminRole.findOne({ userId: requestingUser._id });
    if (roleDoc) {
      if (!roleDoc.isActive) {
        throw new ApiError(403, 'Your admin access has been suspended');
      }
      const allowedKyc = (roleDoc.permissions || []).some((p) =>
        ['VERIFY_SELLERS', 'MANAGE_USERS'].includes(p)
      );
      if (!allowedKyc) {
        throw new ApiError(403, 'Missing required admin permission: VERIFY_SELLERS or MANAGE_USERS');
      }
    }
  }

  const ver = await SellerVerification.findOne({ userId: targetUserId }).select(
    '+kycDocumentPath +kycDocumentMimeType'
  );
  let docPath = ver?.kycDocumentPath || '';
  let docMimeType = ver?.kycDocumentMimeType || '';

  if (!docPath) {
    const appDoc = await SellerApplication.findOne({ user: targetUserId }).select(
      '+documents.storagePath'
    );
    const firstWithFile = (appDoc?.documents || []).find((d) => d.storagePath);
    if (firstWithFile) {
      docPath = firstWithFile.storagePath;
      docMimeType = firstWithFile.mimeType || '';
    }
  }

  if (!docPath) {
    throw new ApiError(404, 'No uploaded KYC document found');
  }

  const absPath = resolvePrivateUploadPath(docPath);
  if (fs.existsSync(absPath)) {
    return {
      buffer: await fs.promises.readFile(absPath),
      mimeType: docMimeType || 'application/octet-stream',
    };
  }

  const fromDb = await readUploadBufferFromGridFS(PRIVATE_UPLOAD_BUCKET, docPath);
  if (fromDb) {
    return {
      buffer: fromDb.buffer,
      mimeType: docMimeType || fromDb.mimeType || 'application/octet-stream',
    };
  }

  throw new ApiError(404, 'KYC file missing on storage');
}

// @desc    Record seller's written suspension or rejection appeal onto SellerVerification for admin review
// @layer   Service
// @access  Private (Seller)
// Ye function sellerSecurity service ke 'submitAccountAppeal' operation se related hai — suspended seller ka appeal statement queue mein save karta hai.
export async function submitAccountAppeal(userId, appealMessage) {
  if (!appealMessage || appealMessage.trim().length < 15) {
    throw new ApiError(400, 'Please describe your appeal in at least 15 characters');
  }
  const ver = await ensureSellerVerification(userId);
  ver.appealStatus = 'SUBMITTED';
  ver.appealMessage = appealMessage.trim();
  ver.securityEvents.unshift({
    event: 'APPEAL_SUBMITTED',
    severity: 'WARNING',
    details: 'Seller submitted suspension/account review appeal',
  });
  await ver.save();
  return ver;
}

// @desc    File a high-priority fraud dispute ticket against fake listing or abusive buyer & escalate riskScore
// @layer   Service
// @access  Private (Seller)
// Ye function sellerSecurity service ke 'submitFraudOrFakeReport' operation se related hai — fraud dispute ticket kholkar listing reportCount ya target riskScore badhata hai.
export async function submitFraudOrFakeReport(reporterUser, { targetType, targetId, reason }) {
  if (!reason || reason.trim().length < 6) {
    throw new ApiError(400, 'Please explain the issue clearly');
  }

  const ticket = await SupportTicket.create({
    userId: reporterUser._id,
    ticketNumber: `FRD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    type: 'DISPUTE',
    category: targetType === 'FAKE_LISTING' ? 'Fake Listing Report' : 'Fraudulent Buyer Report',
    subject: `${targetType}: ${targetId}`,
    description: reason.trim(),
    listingId: targetType === 'FAKE_LISTING' ? targetId : null,
    priority: 'HIGH',
  });

  if (targetType === 'FAKE_LISTING' && targetId) {
    await Listing.updateOne({ _id: targetId }, { $inc: { reportCount: 1 } });
  } else if (targetType === 'BUYER' && targetId) {
    await Seller.updateOne({ userId: targetId }, { $inc: { riskScore: 15 } });
  }

  return ticket;
}

// @desc    Revoke a specific SellerSession and disconnect live sockets belonging to user
// @layer   Service
// @access  Private (Seller)
// Ye function sellerSecurity service ke 'revokeSellerSessionById' operation se related hai — chosen device session terminate karke sockets disconnect karta hai.
export async function revokeSellerSessionById(userId, sessionId) {
  const [seller] = await Promise.all([
    Seller.findOne({ userId }),
    SellerSession.updateOne(
      { userId, sessionId },
      { $set: { isActive: false, revokedAt: new Date() } }
    ),
  ]);
  if (seller) {
    seller.activeSessions = (seller.activeSessions || []).filter((s) => s.sessionId !== sessionId);
    await seller.save();
  }
  disconnectUserSockets(userId, 'SESSION_REVOKED');
  const sessions = await SellerSession.find({ userId }).sort({ createdAt: -1 }).limit(20);
  return { sessions };
}

// @desc    Update detailed per-channel and per-category SellerNotificationPreference toggles synced to Seller
// @layer   Service
// @access  Private (Seller)
// Ye function sellerSecurity service ke 'updateNotificationPreferences' operation se related hai — seller alerts ke channels aur category toggles update karta hai.
export async function updateNotificationPreferences(userId, payload) {
  const pref = await SellerNotificationPreference.findOneAndUpdate(
    { userId },
    { $set: payload },
    { upsert: true, returnDocument: 'after' }
  );
  await Seller.updateOne(
    { userId },
    {
      $set: {
        'notificationPreferences.inApp': pref.inApp,
        'notificationPreferences.email': pref.email,
        'notificationPreferences.push': pref.push,
        'notificationPreferences.soundEnabled': pref.soundEnabled,
      },
    }
  );
  return pref;
}
