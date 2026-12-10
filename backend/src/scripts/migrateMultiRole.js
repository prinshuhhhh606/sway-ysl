import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../config/db.js';
import { logger } from '../config/logger.js';
import {
  SELLER_STATUSES,
  USER_ROLES,
  User,
  getPrimaryRole,
  normalizeUserRoles,
  resolveSafeActiveRole,
} from '../models/User.js';
import {
  SELLER_APPROVAL_STATUSES,
  SELLER_VERIFICATION_STATUSES,
  Seller,
} from '../models/Seller.js';

// @desc    Convert legacy KYC status string into structured SELLER_VERIFICATION_STATUSES enum
// @layer   Migration Helper
// @access  Internal
// Ye function migrateMultiRole script ke 'mapKycToVerificationStatus' operation se related hai — purane lowercase kycStatus values ko unified verification enum mein map karta hai.
function mapKycToVerificationStatus(kycStatus = 'unverified') {
  const lower = String(kycStatus || 'unverified').toLowerCase();
  if (lower === 'verified') return SELLER_VERIFICATION_STATUSES.VERIFIED;
  if (lower === 'rejected') return SELLER_VERIFICATION_STATUSES.REJECTED;
  if (lower === 'pending') return SELLER_VERIFICATION_STATUSES.PENDING;
  return SELLER_VERIFICATION_STATUSES.UNVERIFIED;
}

// @desc    Infer Seller approvalStatus from legacy suspension and KYC verification flags
// @layer   Migration Helper
// @access  Internal
// Ye function migrateMultiRole script ke 'inferLegacyApprovalStatus' operation se related hai — legacy seller records ke approvalStatus backfill karta hai.
function inferLegacyApprovalStatus(seller) {
  if (seller.suspensionStatus === 'SUSPENDED') {
    return SELLER_APPROVAL_STATUSES.SUSPENDED;
  }
  if (seller.kycStatus === 'rejected') {
    return SELLER_APPROVAL_STATUSES.REJECTED;
  }
  if (seller.kycStatus === 'verified' || seller.isVerifiedSeller || seller.businessVerified) {
    return SELLER_APPROVAL_STATUSES.APPROVED;
  }
  return SELLER_APPROVAL_STATUSES.PENDING;
}

/**
 * Idempotent, backward-compatible migration converting legacy single `role` records
 * (USER / ADMIN / SUPER_ADMIN) and existing Seller profiles into `roles[]` and
 * structured Seller business approval state without duplicating or deleting any account.
 */
// @desc    Migrate or rollback legacy single-role users & seller profiles into unified BUYER/SELLER roles array
// @layer   CLI Migration Script
// @access  Internal (Maintenance Script)
// Ye function migrateMultiRole script ke 'runMultiRoleMigration' operation se related hai — purane accounts ko data loss ke bina roles[], activeRole aur sellerStatus mein migrate karta hai (supports --dry-run & --rollback).
export async function runMultiRoleMigration({ dryRun = false, rollback = false } = {}) {
  const summary = {
    dryRun,
    rollback,
    usersInspected: 0,
    usersUpdated: 0,
    sellersInspected: 0,
    sellersUpdated: 0,
    sellerRolesLinked: 0,
  };

  if (rollback) {
    const users = await User.collection.find({}).toArray();
    summary.usersInspected = users.length;

    for (const rawUser of users) {
      const effective = normalizeUserRoles(rawUser.roles, rawUser.role);
      const rollbackRole = effective.includes(USER_ROLES.SUPER_ADMIN)
        ? USER_ROLES.SUPER_ADMIN
        : effective.includes(USER_ROLES.ADMIN)
          ? USER_ROLES.ADMIN
          : 'USER';

      if (rawUser.role !== rollbackRole) {
        summary.usersUpdated += 1;
        if (!dryRun) {
          await User.collection.updateOne(
            { _id: rawUser._id },
            { $set: { role: rollbackRole } }
          );
        }
      }
    }
    return summary;
  }

  const [rawUsers, rawSellers] = await Promise.all([
    User.collection.find({}).toArray(),
    Seller.collection.find({}).toArray(),
  ]);

  const sellerMap = new Map(
    rawSellers.filter((s) => s.userId).map((s) => [s.userId.toString(), s])
  );
  const sellerUserIds = new Set(sellerMap.keys());
  const userMap = new Map(rawUsers.map((u) => [u._id.toString(), u]));

  summary.usersInspected = rawUsers.length;
  summary.sellersInspected = rawSellers.length;

  for (const rawUser of rawUsers) {
    const baseRoles = normalizeUserRoles(rawUser.roles, rawUser.role);
    const roleSet = new Set(baseRoles);

    const linkedSeller = sellerMap.get(rawUser._id.toString());
    if (linkedSeller) {
      roleSet.add(USER_ROLES.BUYER);
      if (!roleSet.has(USER_ROLES.SELLER)) {
        roleSet.add(USER_ROLES.SELLER);
        summary.sellerRolesLinked += 1;
      }
    }

    const nextRoles = normalizeUserRoles(Array.from(roleSet));
    const nextPrimaryRole = getPrimaryRole(nextRoles);
    const effectiveSellerApproval = linkedSeller
      ? linkedSeller.approvalStatus || inferLegacyApprovalStatus(linkedSeller)
      : null;
    const effectiveSellerIsActive = linkedSeller
      ? typeof linkedSeller.isActive === 'boolean'
        ? linkedSeller.isActive
        : linkedSeller.suspensionStatus !== 'SUSPENDED' &&
          effectiveSellerApproval === SELLER_APPROVAL_STATUSES.APPROVED
      : false;
    const derivedSellerStatus = linkedSeller
      ? linkedSeller.suspensionStatus === 'SUSPENDED' ||
        effectiveSellerApproval === SELLER_APPROVAL_STATUSES.SUSPENDED
        ? SELLER_STATUSES.SUSPENDED
        : effectiveSellerApproval === SELLER_APPROVAL_STATUSES.APPROVED && effectiveSellerIsActive
          ? SELLER_STATUSES.APPROVED
          : effectiveSellerApproval === SELLER_APPROVAL_STATUSES.REJECTED
            ? SELLER_STATUSES.REJECTED
            : SELLER_STATUSES.PENDING_VERIFICATION
      : rawUser.sellerStatus || SELLER_STATUSES.NOT_APPLIED;
    const nextActiveRole = resolveSafeActiveRole(
      nextRoles,
      rawUser.activeRole || nextPrimaryRole,
      derivedSellerStatus
    );

    const existingRolesSorted = Array.isArray(rawUser.roles)
      ? rawUser.roles.join(',')
      : '';
    const nextRolesSorted = nextRoles.join(',');
    const needsUpdate =
      existingRolesSorted !== nextRolesSorted ||
      rawUser.role !== nextPrimaryRole ||
      rawUser.sellerStatus !== derivedSellerStatus ||
      rawUser.activeRole !== nextActiveRole;

    if (needsUpdate) {
      summary.usersUpdated += 1;
      if (!dryRun) {
        await User.collection.updateOne(
          { _id: rawUser._id },
          {
            $set: {
              roles: nextRoles,
              role: nextPrimaryRole,
              sellerStatus: derivedSellerStatus,
              activeRole: nextActiveRole,
            },
          }
        );
      }
    }
  }

  for (const rawSeller of rawSellers) {
    const linkedUser = userMap.get(rawSeller.userId?.toString() || '');
    const updates = {};

    if (!rawSeller.storeName) {
      updates.storeName = rawSeller.businessName || rawSeller.displayName || linkedUser?.name || '';
    }
    if (!rawSeller.businessEmail && linkedUser?.email) {
      updates.businessEmail = linkedUser.email;
    }
    if (!rawSeller.businessPhone && (rawSeller.phone || linkedUser?.phone)) {
      updates.businessPhone = rawSeller.phone || linkedUser?.phone || '';
    }
    if (!rawSeller.businessType) {
      updates.businessType = 'INDIVIDUAL';
    }
    if (!rawSeller.businessAddress || !rawSeller.businessAddress.city) {
      updates.businessAddress = {
        line1: rawSeller.businessAddress?.line1 || rawSeller.address || '',
        city: rawSeller.businessAddress?.city || rawSeller.city || '',
        state: rawSeller.businessAddress?.state || rawSeller.state || '',
        pincode: rawSeller.businessAddress?.pincode || rawSeller.pincode || '',
        country: rawSeller.businessAddress?.country || 'India',
      };
    }
    if (!rawSeller.verificationStatus) {
      updates.verificationStatus = mapKycToVerificationStatus(rawSeller.kycStatus);
    }
    if (!rawSeller.approvalStatus) {
      updates.approvalStatus = inferLegacyApprovalStatus(rawSeller);
    }
    const effectiveApproval = updates.approvalStatus || rawSeller.approvalStatus;
    if (typeof rawSeller.isActive !== 'boolean') {
      updates.isActive =
        rawSeller.suspensionStatus !== 'SUSPENDED' &&
        effectiveApproval === SELLER_APPROVAL_STATUSES.APPROVED;
    }
    if (!rawSeller.submittedAt) {
      updates.submittedAt = rawSeller.createdAt || new Date();
    }
    if (rawSeller.rejectionReason === undefined) {
      updates.rejectionReason = '';
    }

    if (Object.keys(updates).length > 0) {
      summary.sellersUpdated += 1;
      if (!dryRun) {
        await Seller.collection.updateOne({ _id: rawSeller._id }, { $set: updates });
      }
    }
  }

  return summary;
}

const isCliEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCliEntry) {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run');
  const rollback = args.has('--rollback');

  // @desc    Execute CLI migration runner when file is invoked directly via Node
  // @layer   CLI Entry
  // @access  Internal
  // Ye CLI block DB connect karke migration run karta hai aur finish hone par MongoDB disconnect kar deta hai.
  connectDB()
    .then(async () => {
      const summary = await runMultiRoleMigration({ dryRun, rollback });
      logger.info('Multi-role migration finished', summary);
      if (mongoose.connection.readyState === 1) {
        await disconnectDB();
      }
      process.exit(0);
    })
    .catch(async (err) => {
      logger.error('Multi-role migration failed', { error: err.message });
      if (mongoose.connection.readyState === 1) {
        await disconnectDB().catch(() => {});
      }
      process.exit(1);
    });
}
