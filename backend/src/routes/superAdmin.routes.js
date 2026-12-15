import { Router } from 'express';
import * as superAdminController from '../controllers/superAdmin.controller.js';
import * as superAdminService from '../services/superAdmin.service.js';
import * as deliveryPricingService from '../services/deliveryPricing.service.js';
import { DeliveryPricing } from '../models/DeliveryPricing.js';
import { Vehicle } from '../models/Vehicle.js';
import { recordAuditLog } from '../services/audit.service.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { USER_ROLES } from '../models/User.js';
import {
  createAdminSchema,
  updateAdminAccessSchema,
} from '../validators/superAdmin.validator.js';

const router = Router();

// @desc    Restrict all Super Admin routes to authenticated SUPER_ADMIN users
// @layer   Router Middleware
// @access  Private (Super Admin Only)
// Ye middleware super-admin ke saare endpoints ko strictly SUPER_ADMIN role tak restrict karta hai.
router.use(authenticate, authorizeRoles(USER_ROLES.SUPER_ADMIN));

// @desc    Get platform-wide Super Admin KPI overview
// @route   GET /api/super-admin/overview
// @access  Private (Super Admin)
// Ye route superAdmin module ke 'getOverview' operation se related hai — poore marketplace ke metrics aur system health overview fetch karta hai.
router.get('/overview', superAdminController.getOverview);

// @desc    List all admin accounts and their assigned permission matrices
// @route   GET /api/super-admin/admins
// @access  Private (Super Admin)
// Ye route superAdmin module ke 'getAdmins' operation se related hai — sabhi admin accounts aur unke role permissions list karta hai.
router.get('/admins', superAdminController.getAdmins);

// @desc    Create a new Admin account with explicit permission scope
// @route   POST /api/super-admin/admins
// @access  Private (Super Admin)
// Ye route superAdmin module ke 'createAdmin' operation se related hai — naya ADMIN account validated permissions ke saath create karta hai.
router.post('/admins', validate(createAdminSchema), superAdminController.createAdmin);

// @desc    Update an Admin account's permissions, active status, or restrictions
// @route   PATCH /api/super-admin/admins/:adminId/access
// @access  Private (Super Admin)
// Ye route superAdmin module ke 'updateAdminAccess' operation se related hai — admin ke permissions aur account status ko securely update karta hai.
router.patch(
  '/admins/:adminId/access',
  validate(updateAdminAccessSchema),
  superAdminController.updateAdminAccess
);

// @desc    Fetch searchable platform audit trail logs
// @route   GET /api/super-admin/audit-logs
// @access  Private (Super Admin)
// Ye route superAdmin module ke 'getAuditLogs' operation se related hai — system-wide admin aur user actions ke audit logs filter karke deta hai.
router.get(
  '/audit-logs',
  asyncHandler(async (req, res) => {
    const data = await superAdminService.getAuditLogs(req.query);
    res.status(200).json(new ApiResponse(200, data, 'Audit logs fetched'));
  })
);

// @desc    Get platform security center summary (suspended admins, high-risk signals, blocks)
// @route   GET /api/super-admin/security-center
// @access  Private (Super Admin)
// Ye route superAdmin module ke 'getSecurityCenterData' operation se related hai — security alerts, suspended accounts aur fraud signals load karta hai.
router.get(
  '/security-center',
  asyncHandler(async (_req, res) => {
    const data = await superAdminService.getSecurityCenterData();
    res.status(200).json(new ApiResponse(200, data, 'Security center overview fetched'));
  })
);

// @desc    Generate Super Admin platform executive summary report
// @route   GET /api/super-admin/reports
// @access  Private (Super Admin)
// Ye route superAdmin module ke 'getPlatformReportsSummary' operation se related hai — listings, orders, deals, disputes aur user growth summary compile karta hai.
router.get(
  '/reports',
  asyncHandler(async (_req, res) => {
    const data = await superAdminService.getPlatformReportsSummary();
    res.status(200).json(new ApiResponse(200, data, 'Super admin reports fetched'));
  })
);

// @desc    Get platform-wide revenue, commission, and GMV analytics
// @route   GET /api/super-admin/revenue-analytics
// @access  Private (Super Admin)
// Ye route superAdmin module ke 'getRevenueAnalyticsSummary' operation se related hai — platform revenue, commission aur payment analytics calculate karta hai.
router.get(
  '/revenue-analytics',
  asyncHandler(async (_req, res) => {
    const data = await superAdminService.getRevenueAnalyticsSummary();
    res.status(200).json(new ApiResponse(200, data, 'Platform revenue analytics fetched'));
  })
);

// @desc    Update global platform commission and marketplace configuration settings
// @route   PUT /api/super-admin/platform-settings
// @access  Private (Super Admin)
// Ye route superAdmin module ke 'updateSuperAdminPlatformSettings' operation se related hai — platform commission rates aur global rules DB mein save karta hai.
router.put(
  '/platform-settings',
  asyncHandler(async (req, res) => {
    const config = await superAdminService.updateSuperAdminPlatformSettings(req.user, req.body);
    res.status(200).json(new ApiResponse(200, { config }, 'Platform settings updated'));
  })
);

// @desc    Fetch global Super Admin delivery pricing & vehicle configuration rules
// @route   GET /api/super-admin/delivery-pricing
// @access  Private (Super Admin)
// Ye route super-admin ko global delivery fares, commission aur serviceable zone rules load karta hai.
router.get(
  '/delivery-pricing',
  asyncHandler(async (_req, res) => {
    const data = await deliveryPricingService.getDeliveryConfiguration({
      includeInactiveVehicles: true,
    });
    res.status(200).json(new ApiResponse(200, data, 'Super Admin delivery pricing fetched'));
  })
);

// @desc    Update global platform-wide delivery pricing, commissions, service zones & vehicle fares
// @route   PUT /api/super-admin/delivery-pricing
// @access  Private (Super Admin)
// Ye route super-admin ko global delivery policies, taxes, vehicle tariffs aur service zones update karne deta hai.
router.put(
  '/delivery-pricing',
  asyncHandler(async (req, res) => {
    const allowed = [
      'serviceableCities',
      'serviceablePincodes',
      'maxServiceDistanceKm',
      'riderSearchRadiusKm',
      'riderAssignmentTimeoutSeconds',
      'waitingChargePerMinute',
      'taxRate',
      'platformDeliveryFeeRate',
      'otpExpiryMinutes',
      'otpMaxAttempts',
      'allowCodDelivery',
      'enforceServiceableZones',
    ];
    const updates = {};
    for (const k of allowed) {
      if (req.body?.[k] !== undefined) updates[k] = req.body[k];
    }
    if (updates.maxServiceDistanceKm === undefined && req.body?.maxDistanceKm !== undefined) {
      updates.maxServiceDistanceKm = Number(req.body.maxDistanceKm);
    }

    const pricingConfig = await DeliveryPricing.findOneAndUpdate(
      { key: 'GLOBAL' },
      { $set: { ...updates, updatedBy: req.user._id } },
      { upsert: true, returnDocument: 'after' }
    );

    if (Array.isArray(req.body?.vehicles)) {
      for (const item of req.body.vehicles) {
        if (!item?.type) continue;
        const vUpdates = {};
        for (const f of [
          'baseFare',
          'perKmRate',
          'handlingCharge',
          'minFare',
          'maxWeightKg',
          'taxRate',
          'isActive',
          'supportedCities',
        ]) {
          if (item[f] !== undefined) vUpdates[f] = item[f];
        }
        if (item.maxDimensionsCm) vUpdates.maxDimensionsCm = item.maxDimensionsCm;
        await Vehicle.findOneAndUpdate({ type: item.type }, { $set: vUpdates });
      }
    }

    await recordAuditLog({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'SUPER_ADMIN_UPDATE_DELIVERY_PRICING',
      entityType: 'DeliveryPricing',
      entityId: pricingConfig._id,
      metadata: { updatedPricingKeys: Object.keys(updates) },
    });

    const latest = await deliveryPricingService.getDeliveryConfiguration({
      includeInactiveVehicles: true,
    });
    res.status(200).json(new ApiResponse(200, latest, 'Global delivery pricing updated'));
  })
);

export default router;
