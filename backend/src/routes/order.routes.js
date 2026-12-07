import { Router } from 'express';
import { z } from 'zod';
import * as orderController from '../controllers/order.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ORDER_STATUSES } from '../models/Order.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';

const router = Router();
router.use(authenticate, resolveSellerTenant);

const createOrderSchema = z.object({
  body: z.object({
    quantity: z.coerce.number().int().min(1).max(20).optional().default(1),
    paymentMethod: z.enum(['RAZORPAY', 'UPI_ESCROW', 'COD']).optional().default('UPI_ESCROW'),
    couponCode: z.string().trim().max(24).optional(),
    agreedPrice: z.coerce.number().min(1).optional(),
    fullName: z.string().trim().min(2).max(80).optional(),
    line1: z.string().trim().max(240).optional(),
    city: z.string().trim().max(80).optional(),
    state: z.string().trim().max(80).optional(),
    pincode: z.string().trim().max(12).optional(),
    phone: z.string().trim().max(15).optional(),
  }),
});

const updateStatusSchema = z.object({
  body: z.object({
    status: z.enum(Object.values(ORDER_STATUSES)),
    reason: z.string().trim().max(400).optional(),
    carrier: z.string().trim().max(100).optional(),
    trackingNumber: z.string().trim().max(100).optional(),
    trackingUrl: z.string().trim().max(400).optional(),
  }),
});

const verifyOrderPaymentSchema = z.object({
  body: z.object({
    razorpayOrderId: z.string().trim().min(1),
    razorpayPaymentId: z.string().trim().min(1),
    razorpaySignature: z.string().trim().min(1),
  }),
});

router.get(
  '/seller',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_ORDERS),
  orderController.getSellerOrders
);

router.get('/buyer', orderController.getBuyerOrders);
router.post('/listing/:listingId', validate(createOrderSchema), orderController.createOrder);
router.get('/:id', orderController.getOrder);

router.get('/:id/invoice', orderController.getInvoice);
router.patch(
  '/:id/status',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_ORDERS),
  validate(updateStatusSchema),
  orderController.updateOrderStatus
);
router.post('/:id/payment/initiate', orderController.initiatePayment);
router.post('/:id/payment/verify', validate(verifyOrderPaymentSchema), orderController.verifyPayment);
router.post('/:id/return', orderController.requestReturn);
router.post('/:id/cancel', orderController.cancelOrder);

export default router;
