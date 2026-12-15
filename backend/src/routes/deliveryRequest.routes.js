import { Router } from 'express';
import { z } from 'zod';
import * as deliveryRequestController from '../controllers/deliveryRequest.controller.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authorizeRoles, requireApprovedSeller } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import {
  requireCustomerPanel,
  requirePanelRole,
  requireSellerPanel,
} from '../middleware/panel.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { DELIVERY_METHODS } from '../models/Delivery.js';
import { VEHICLE_TYPES } from '../models/Vehicle.js';
import { DELIVERY_SPEEDS } from '../models/DeliveryRequest.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { USER_ROLES } from '../models/User.js';

const router = Router();
router.use(authenticate, requireActiveAccount, resolveSellerTenant);

const createRequestSchema = z.object({
  body: z.object({
    orderId: z.string().trim().min(1),
    deliveryMethod: z.enum(Object.values(DELIVERY_METHODS)),
    deliverySpeed: z.enum(Object.values(DELIVERY_SPEEDS)).optional(),
    vehicleCategory: z.string().trim().optional().nullable(),
    deliveryAddress: z.record(z.any()).optional(),
    pickupAddress: z.record(z.any()).optional(),
    deliveryCoordinates: z.record(z.any()).optional(),
    pickupCoordinates: z.record(z.any()).optional(),
    pickupSchedule: z.record(z.any()).optional(),
    mutualArrangement: z.record(z.any()).optional(),
  }),
});

router.post(
  '/',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  validate(createRequestSchema),
  deliveryRequestController.createDeliveryRequest
);

router.get(
  '/my',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  deliveryRequestController.getMyDeliveryRequests
);

router.get(
  '/seller',
  requireSellerPanel,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_ORDERS),
  deliveryRequestController.getSellerDeliveryRequests
);

router.get(
  '/:id',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  deliveryRequestController.getDeliveryRequestById
);

router.patch(
  '/:id/confirm',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER),
  deliveryRequestController.confirmDeliveryRequest
);

router.patch(
  '/:id/accept',
  requireSellerPanel,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_ORDERS),
  deliveryRequestController.acceptDeliveryRequest
);

router.patch(
  '/:id/reject',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER),
  deliveryRequestController.rejectDeliveryRequest
);

router.patch(
  '/:id/verify-otp',
  requireSellerPanel,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_ORDERS),
  deliveryRequestController.verifyHandoverOtp
);

export default router;
