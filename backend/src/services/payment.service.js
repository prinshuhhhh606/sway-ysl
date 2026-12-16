import mongoose from 'mongoose';
import crypto from 'node:crypto';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import {
  Delivery,
  DELIVERY_METHODS,
  DELIVERY_PAYMENT_STATUSES,
  DELIVERY_STATUSES,
} from '../models/Delivery.js';
import { Payment, PAYMENT_RECORD_STATUSES } from '../models/Payment.js';
import { DeliveryRequest, DELIVERY_REQUEST_STATUSES } from '../models/DeliveryRequest.js';
import { Deal, DEAL_STATUSES } from '../models/Deal.js';
import { SELLER_APPROVAL_STATUSES, Seller } from '../models/Seller.js';
import { Promotion, PROMOTION_STATUSES } from '../models/Promotion.js';
import { PromotionPlan } from '../models/PromotionPlan.js';
import { Listing, INVENTORY_STATUSES, LISTING_STATUSES } from '../models/Listing.js';
import { SellerCoupon } from '../models/SellerCoupon.js';
import { ScheduledJob, JOB_TYPES } from '../models/ScheduledJob.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { ensureDefaultCatalog } from '../config/seedDefaults.js';
import { createNotification } from './notification.service.js';
import { recordAuditLog } from './audit.service.js';
import { enqueueScheduledJob } from './jobQueue.service.js';
import { emitAdminEvent, emitToUser } from '../socket/index.js';
import { buildDeliveryQuotations } from './deliveryPricing.service.js';
import { generateNumericOtp, hashOtp } from '../utils/otpCrypto.js';

// @desc    Sign fallback promotion checkout payload using server HMAC when Razorpay is unconfigured
// @layer   Service Security Helper
// @access  Internal
// Ye helper server-signed HMAC checkout signature banata hai promotion verification ke liye.
function signCheckoutToken(promotionId, sellerId, amount) {
  return crypto
    .createHmac('sha256', env.jwtSecret)
    .update(`${promotionId}:${sellerId}:${amount}`)
    .digest('hex');
}

async function requestRazorpayRefund(paymentId, amount) {
  if (!env.razorpayKeyId || !env.razorpayKeySecret) {
    throw new ApiError(400, 'Razorpay credentials are not configured');
  }
  if (!paymentId) {
    throw new ApiError(400, 'The paid order has no Razorpay payment reference');
  }

  const auth = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
  const response = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}/refunds`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(amount ? { amount: Math.round(amount * 100) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.id) {
    throw new ApiError(502, 'Razorpay refund request failed');
  }
  return data;
}

// @desc    Initiate a full or partial Razorpay refund and persist a pending refund ledger entry
// @layer   Service
// @access  Private (Admin / Authorized Order Flow)
export async function initiateOrderRefund(orderId, { amount, reason = '' } = {}) {
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (
    order.paymentStatus === PAYMENT_STATUSES.REFUNDED ||
    order.status === ORDER_STATUSES.REFUNDED
  ) {
    throw new ApiError(409, 'This order has already been refunded');
  }
  if (
    ![PAYMENT_STATUSES.PAID, PAYMENT_STATUSES.CAPTURED, PAYMENT_STATUSES.PARTIALLY_REFUNDED].includes(
      order.paymentStatus
    )
  ) {
    throw new ApiError(400, 'Only a paid order can be refunded');
  }

  const paymentTx = await Transaction.findOne({
    orderId: order._id,
    type: TRANSACTION_TYPES.ORDER_PAYMENT,
  });
  if (!paymentTx?.providerPaymentId) {
    throw new ApiError(400, 'The order has no verified Razorpay payment reference');
  }

  const completedRefunds = await Transaction.find({
    orderId: order._id,
    type: TRANSACTION_TYPES.REFUND,
    status: TRANSACTION_STATUSES.COMPLETED,
  }).select('grossAmount');
  const refundedSoFar = completedRefunds.reduce(
    (sum, tx) => sum + Math.max(0, Number(tx.grossAmount || 0)),
    0
  );
  const remaining = Math.max(0, Number(order.totalAmount || 0) - refundedSoFar);
  const refundAmount = amount === undefined ? remaining : Number(amount);
  if (
    !Number.isFinite(refundAmount) ||
    refundAmount <= 0 ||
    refundAmount > remaining
  ) {
    throw new ApiError(400, `Refund amount must be between ₹1 and ₹${remaining}`);
  }

  const pendingRefund = await Transaction.findOne({
    orderId: order._id,
    type: TRANSACTION_TYPES.REFUND,
    status: TRANSACTION_STATUSES.PENDING,
  });
  if (pendingRefund) {
    throw new ApiError(409, 'A refund is already pending for this order');
  }

  const providerRefund = await requestRazorpayRefund(paymentTx.providerPaymentId, refundAmount);
  const refundTx = await Transaction.create({
    sellerId: order.sellerId,
    orderId: order._id,
    type: TRANSACTION_TYPES.REFUND,
    grossAmount: refundAmount,
    platformFee: 0,
    netAmount: -refundAmount,
    status: TRANSACTION_STATUSES.PENDING,
    provider: 'RAZORPAY',
    providerPaymentId: paymentTx.providerPaymentId,
    providerRefundId: providerRefund.id,
    reference: `RZP-REF-${providerRefund.id}`,
    metadata: { reason, initiatedAt: new Date().toISOString() },
  });

  order.paymentStatus = PAYMENT_STATUSES.REFUND_PENDING;
  order.status = ORDER_STATUSES.REFUND_PENDING;
  order.statusHistory.push({
    status: ORDER_STATUSES.REFUND_PENDING,
    note: reason || 'Razorpay refund initiated',
    updatedAt: new Date(),
  });
  await order.save();

  return { order, refund: refundTx };
}

// @desc    Calculate seller financial totals (earnings, refunds, platform fees, payouts & available balance)
// @layer   Service
// @access  Private (Approved Seller / MANAGE_FINANCE Staff)
// Ye function payment service ke 'getSellerEarnings' operation se related hai — completed orders, refunds aur payouts se net available withdrawable balance nikalta hai.
export async function getSellerEarnings(userId) {
  const seller = await Seller.findOne({ userId });
  const transactions = await Transaction.find({ sellerId: userId }).sort({ createdAt: -1 });

  let completedEarnings = 0;
  let pendingPayments = 0;
  let refundsTotal = 0;
  let totalCommission = 0;
  let totalPayouts = 0;

  for (const tx of transactions) {
    if (tx.type === TRANSACTION_TYPES.ORDER_PAYMENT) {
      if (tx.status === TRANSACTION_STATUSES.COMPLETED) {
        completedEarnings += tx.netAmount || 0;
        totalCommission += tx.platformFee || 0;
      } else if (tx.status === TRANSACTION_STATUSES.PENDING) {
        pendingPayments += tx.netAmount || 0;
      }
    } else if (tx.type === TRANSACTION_TYPES.REFUND && tx.status === TRANSACTION_STATUSES.COMPLETED) {
      refundsTotal += Math.abs(tx.netAmount || 0);
    } else if (tx.type === TRANSACTION_TYPES.PAYOUT && tx.status !== TRANSACTION_STATUSES.FAILED) {
      totalPayouts += Math.abs(tx.netAmount || 0);
    }
  }

  const totalEarnings = Math.max(0, completedEarnings - refundsTotal);
  const availableBalance = Math.max(0, totalEarnings - totalPayouts);

  return {
    totalEarnings,
    pendingPayments,
    completedPayments: completedEarnings,
    refunds: refundsTotal,
    commissionFees: totalCommission,
    totalPayouts,
    availableBalance,
    bankDetails: seller?.bankDetails || {
      accountHolderName: '',
      bankName: '',
      accountNumberMasked: '',
      accountLast4: '',
      ifscCode: '',
      upiId: '',
    },
    razorpayConfigured: Boolean(env.razorpayKeyId && env.razorpayKeySecret),
  };
}

// @desc    Fetch seller ledger transactions filtered by type and status
// @layer   Service
// @access  Private (Approved Seller / MANAGE_FINANCE Staff)
// Ye function payment service ke 'listSellerTransactions' operation se related hai — seller ke order payments, refunds aur payouts list karta hai.
export async function listSellerTransactions(userId, query = {}) {
  const { type = 'ALL', status = 'ALL' } = query;
  const filter = { sellerId: userId };
  if (type !== 'ALL' && Object.values(TRANSACTION_TYPES).includes(type)) {
    filter.type = type;
  } else {
    filter.type = { $ne: TRANSACTION_TYPES.RIDER_EARNING };
  }
  if (status !== 'ALL' && Object.values(TRANSACTION_STATUSES).includes(status)) {
    filter.status = status;
  }

  const transactions = await Transaction.find(filter)
    .sort({ createdAt: -1 })
    .populate('orderId', 'orderNumber status totalAmount')
    .populate('promotionId', 'planTitle durationDays status');

  return transactions;
}

// @desc    Validate seller bank/UPI destination & balance (>= ₹100) and enqueue a pending payout request
// @layer   Service
// @access  Private (Approved Seller)
// Ye function payment service ke 'requestSellerPayout' operation se related hai — minimum ₹100 aur available balance check karke BANK/UPI payout transaction banata hai.
export async function requestSellerPayout(user, { amount, method }) {
  const seller = await Seller.findOne({ userId: user._id });
  if (!seller) {
    throw new ApiError(403, 'Seller profile required for payout requests');
  }
  if (
    seller.isActive === false ||
    seller.suspensionStatus === 'SUSPENDED' ||
    seller.approvalStatus !== SELLER_APPROVAL_STATUSES.APPROVED
  ) {
    throw new ApiError(403, 'Only approved and active sellers can request payouts');
  }
  const bank = seller.bankDetails || {};
  const hasBank = Boolean(bank.accountNumberMasked && bank.ifscCode);
  const hasUpi = Boolean(bank.upiId);

  if (method === 'BANK' && !hasBank) {
    throw new ApiError(400, 'Please save your bank account number and IFSC code first');
  }
  if (method === 'UPI' && !hasUpi) {
    throw new ApiError(400, 'Please save a verified UPI ID first');
  }

  const earnings = await getSellerEarnings(user._id);
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount < 100) {
    throw new ApiError(400, 'Minimum payout request amount is ₹100');
  }
  if (numericAmount > earnings.availableBalance) {
    throw new ApiError(
      400,
      `Requested amount exceeds available balance (₹${earnings.availableBalance.toLocaleString('en-IN')})`
    );
  }

  const maskedTarget = method === 'UPI' ? bank.upiId : `${bank.bankName || 'Bank'} ${bank.accountNumberMasked}`;
  const reference = `PAY-${Date.now().toString().slice(-7)}`;

  const payoutTx = await Transaction.create({
    sellerId: user._id,
    type: TRANSACTION_TYPES.PAYOUT,
    grossAmount: numericAmount,
    platformFee: 0,
    netAmount: numericAmount,
    status: TRANSACTION_STATUSES.PENDING,
    provider: 'BANK_PAYOUT',
    reference,
    payoutDestination: {
      method,
      maskedTarget,
    },
    metadata: { requestedAt: new Date().toISOString() },
  });

  await createNotification({
    userId: user._id,
    type: NOTIFICATION_TYPES.PAYMENT_RECEIVED,
    title: `Payout requested: ₹${numericAmount.toLocaleString('en-IN')}`,
    body: `Transfer ${reference} to ${maskedTarget} is pending finance review and verification.`,
    link: '/seller/payments',
    metadata: { transactionId: payoutTx._id },
  });

  return { payout: payoutTx, earnings: await getSellerEarnings(user._id) };
}

// @desc    Cryptographically verify incoming Razorpay x-razorpay-signature header using constant-time HMAC-SHA256
// @layer   Service Security
// @access  Public (Webhook)
// Ye function payment service ke 'verifyRazorpayWebhookSignature' operation se related hai — raw webhook body ko webhook secret HMAC se timing-safe verify karta hai.
export async function verifyRazorpayWebhookSignature(rawBodyString, signature) {
  if (!env.razorpayWebhookSecret) {
    throw new ApiError(400, 'Razorpay webhook secret is not configured');
  }
  if (!signature || typeof signature !== 'string') {
    throw new ApiError(400, 'Missing Razorpay webhook signature');
  }
  const expected = crypto
    .createHmac('sha256', env.razorpayWebhookSecret)
    .update(rawBodyString)
    .digest('hex');

  const expectedBuf = Buffer.from(expected, 'hex');
  const incomingBuf = Buffer.from(signature, 'hex');
  const valid =
    expectedBuf.length === incomingBuf.length && crypto.timingSafeEqual(expectedBuf, incomingBuf);

  if (!valid) {
    throw new ApiError(401, 'Invalid payment webhook signature');
  }
  return { verified: true };
}

// @desc    Idempotently reconcile Razorpay payment.captured, payment.failed & refund.processed webhooks with orders/promotions/inventory
// @layer   Service
// @access  Public (Webhook Signature Verified)
// Ye function payment service ke 'processRazorpayWebhookEvent' operation se related hai — capture par order/promotion confirm, fail par stock/coupon restore aur refund par ledger update karta hai.
export async function processRazorpayWebhookEvent(rawBodyString, signature) {
  await verifyRazorpayWebhookSignature(rawBodyString, signature);

  let event;
  try {
    event = JSON.parse(rawBodyString);
  } catch {
    throw new ApiError(400, 'Malformed Razorpay webhook JSON payload');
  }

  const eventType = event?.event || '';
  const paymentEntity = event?.payload?.payment?.entity || {};
  const refundEntity = event?.payload?.refund?.entity || {};
  const providerRefundId = refundEntity.id || '';
  const providerOrderId = paymentEntity.order_id || refundEntity.order_id || '';
  const providerPaymentId = paymentEntity.id || refundEntity.payment_id || '';
  const webhookEventId =
    event?.id || `${eventType}:${providerPaymentId || providerOrderId || providerRefundId}`;

  if (!providerOrderId && !providerPaymentId) {
    return { verified: true, eventType, processed: false };
  }

  let paymentDoc = null;
  if (providerPaymentId) {
    paymentDoc = await Payment.findOne({ razorpayPaymentId: providerPaymentId });
  }
  if (!paymentDoc && providerOrderId) {
    paymentDoc = await Payment.findOne({ razorpayOrderId: providerOrderId });
  }
  if (paymentDoc && Array.isArray(paymentDoc.webhookEventIds) && paymentDoc.webhookEventIds.includes(webhookEventId)) {
    return { verified: true, eventType, processed: true, idempotent: true, replayed: true };
  }

  // Locate linked order, promotion or delivery transaction idempotently
  let tx = null;
  if (eventType.startsWith('refund.')) {
    if (providerRefundId) {
      tx = await Transaction.findOne({ providerRefundId });
    }
    if (!tx && providerPaymentId) {
      tx = await Transaction.findOne({
        providerPaymentId,
        type: { $in: [TRANSACTION_TYPES.REFUND, TRANSACTION_TYPES.DELIVERY_REFUND] },
      });
    }
  } else {
    if (providerPaymentId) {
      tx = await Transaction.findOne({
        providerPaymentId,
        type: { $in: [TRANSACTION_TYPES.ORDER_PAYMENT, TRANSACTION_TYPES.DELIVERY_PAYMENT] },
      });
    }
    if (!tx && providerOrderId) {
      tx = await Transaction.findOne({ providerOrderId });
    }
  }

  if (eventType === 'payment.captured') {
    if (paymentDoc) {
      const targetOrder = await Order.findById(paymentDoc.orderId);
      if (targetOrder) {
        const result = await finalizePaidMarketplaceOrder({
          order: targetOrder,
          paymentDoc,
          razorpayOrderId: providerOrderId || paymentDoc.razorpayOrderId,
          razorpayPaymentId: providerPaymentId,
          razorpaySignature: paymentDoc.razorpaySignature || '',
          webhookEventId,
          note: `Webhook verified payment (${providerPaymentId})`,
        });
        return {
          verified: true,
          eventType,
          processed: true,
          idempotent: Boolean(result.alreadyVerified),
          paymentId: paymentDoc._id,
          orderId: targetOrder._id,
        };
      }
    }
    if (tx) {
      if (tx.status !== TRANSACTION_STATUSES.COMPLETED) {
        tx.status = TRANSACTION_STATUSES.COMPLETED;
        tx.providerPaymentId = providerPaymentId;
        tx.verifiedSignature = true;
        await tx.save();
      }
      if (tx.orderId) {
        const ord = await Order.findById(tx.orderId);
        if (ord && ord.paymentStatus !== PAYMENT_STATUSES.REFUNDED) {
          const nextStatus =
            ord.status === ORDER_STATUSES.PENDING_PAYMENT ? ORDER_STATUSES.CONFIRMED : ord.status;
          const updatedOrd = await Order.findOneAndUpdate(
            { _id: ord._id, paymentStatus: { $ne: PAYMENT_STATUSES.PAID } },
            {
              $set: {
                paymentStatus: PAYMENT_STATUSES.PAID,
                paymentMethod: 'RAZORPAY',
                paymentReference: providerPaymentId,
                status: nextStatus,
                paymentExpiresAt: null,
              },
              $push: {
                statusHistory: {
                  status: nextStatus,
                  note: `Webhook verified payment (${providerPaymentId})`,
                  updatedAt: new Date(),
                },
              },
            },
            { returnDocument: 'after' }
          );
          await ScheduledJob.updateMany(
            { jobType: JOB_TYPES.EXPIRE_UNPAID_ORDER, entityId: ord._id, status: 'PENDING' },
            { $set: { status: 'CANCELLED' } }
          );
          if (updatedOrd) {
            await Listing.updateOne(
              {
                _id: ord.listingId,
                inventoryQuantity: { $lte: 0 },
                status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
              },
              {
                $set: {
                  status: LISTING_STATUSES.SOLD,
                  inventoryStatus: INVENTORY_STATUSES.SOLD,
                  soldAt: new Date(),
                },
                $push: {
                  statusHistory: {
                    status: LISTING_STATUSES.SOLD,
                    actorRole: 'SYSTEM',
                    reason: 'Payment captured for the final inventory unit',
                  },
                },
              }
            );
            await createNotification({
              userId: ord.sellerId,
              type: NOTIFICATION_TYPES.PAYMENT_RECEIVED,
              category: 'PAYMENTS',
              title: `Payment verified for ${ord.orderNumber}`,
              body: `Razorpay confirmed ₹${ord.totalAmount.toLocaleString('en-IN')} payment.`,
              link: '/seller/orders',
              metadata: { orderId: ord._id },
            });
          }
        }
      }
      if (tx.deliveryId) {
        const deliv = await Delivery.findById(tx.deliveryId);
        if (deliv && deliv.paymentStatus !== DELIVERY_PAYMENT_STATUSES.PAID && deliv.paymentStatus !== DELIVERY_PAYMENT_STATUSES.REFUNDED) {
          const orderDoc = await Order.findById(deliv.orderId);
          const paidAmount =
            orderDoc?.paymentStatus === PAYMENT_STATUSES.PAID
              ? deliv.quotation.deliveryTotal
              : deliv.quotation.grandTotal;
          const updatedDeliv = await Delivery.findOneAndUpdate(
            { _id: deliv._id, paymentStatus: { $ne: DELIVERY_PAYMENT_STATUSES.PAID } },
            {
              $set: {
                paymentStatus: DELIVERY_PAYMENT_STATUSES.PAID,
                razorpayPaymentId: providerPaymentId,
                paidAmount,
                paidAt: new Date(),
                status: DELIVERY_STATUSES.DELIVERY_REQUESTED,
                sellerReviewStatus: 'PENDING_REVIEW',
              },
              $push: {
                statusHistory: {
                  status: DELIVERY_STATUSES.DELIVERY_REQUESTED,
                  note: `Webhook verified delivery payment (${providerPaymentId}); sent to Seller for Delivery Boy assignment`,
                  actorRole: 'SYSTEM',
                  createdAt: new Date(),
                },
              },
            },
            { returnDocument: 'after' }
          );
          if (updatedDeliv) {
            await Order.updateOne(
              { _id: deliv.orderId, paymentStatus: { $ne: PAYMENT_STATUSES.PAID } },
              {
                $set: {
                  paymentStatus: PAYMENT_STATUSES.PAID,
                  paymentMethod: 'RAZORPAY',
                  paymentReference: providerPaymentId,
                  status: ORDER_STATUSES.CONFIRMED,
                },
              }
            );
            await createNotification({
              userId: updatedDeliv.sellerId,
              type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
              category: 'DELIVERY',
              title: `New Delivery Request (${updatedDeliv.bookingNumber})`,
              body: `Payment verified for ${updatedDeliv.vehicleType}. Review request and assign a Delivery Boy.`,
              link: '/seller/deliveries',
              metadata: { deliveryId: updatedDeliv._id },
            });
          }
        }
      }
      if (tx.promotionId) {
        const promo = await Promotion.findById(tx.promotionId);
        if (promo && promo.status === PROMOTION_STATUSES.PENDING_PAYMENT) {
          const startsAt = new Date();
          const expiresAt = new Date(startsAt.getTime() + promo.durationDays * 86400000);
          promo.status = PROMOTION_STATUSES.ACTIVE;
          promo.startsAt = startsAt;
          promo.expiresAt = expiresAt;
          promo.providerPaymentId = providerPaymentId;
          await promo.save();
          await Listing.findByIdAndUpdate(promo.listingId, {
            $set: {
              activePromotion: {
                planKey: promo.planKey,
                planTitle: promo.planTitle,
                promotionId: promo._id,
                boostScore: promo.boostScore,
                expiresAt,
              },
            },
          });
        }
      }
    } else if (providerOrderId) {
      const promo = await Promotion.findOne({ providerOrderId });
      if (promo && promo.status === PROMOTION_STATUSES.PENDING_PAYMENT) {
        const startsAt = new Date();
        const expiresAt = new Date(startsAt.getTime() + promo.durationDays * 86400000);
        const activated = await Promotion.findOneAndUpdate(
          { _id: promo._id, status: PROMOTION_STATUSES.PENDING_PAYMENT },
          { $set: { status: PROMOTION_STATUSES.ACTIVE, startsAt, expiresAt, providerPaymentId } },
          { returnDocument: 'after' }
        );
        if (activated) {
          const webhookTx = await Transaction.create({
            sellerId: promo.sellerId,
            promotionId: promo._id,
            type: TRANSACTION_TYPES.PROMOTION_PAYMENT,
            grossAmount: promo.price,
            platformFee: 0,
            netAmount: promo.price,
            status: TRANSACTION_STATUSES.COMPLETED,
            provider: 'RAZORPAY',
            providerOrderId: promo.providerOrderId,
            providerPaymentId,
            verifiedSignature: true,
            reference: `PROMO-${promo._id.toString().slice(-6).toUpperCase()}`,
            metadata: { planKey: promo.planKey, planTitle: promo.planTitle },
          });
          await Promotion.updateOne({ _id: promo._id }, { $set: { transactionId: webhookTx._id } });
          await Listing.findByIdAndUpdate(promo.listingId, {
            $set: {
              activePromotion: {
                planKey: promo.planKey,
                planTitle: promo.planTitle,
                promotionId: promo._id,
                boostScore: promo.boostScore,
                expiresAt,
              },
            },
          });
          await enqueueScheduledJob({
            jobType: JOB_TYPES.PROMOTION_EXPIRY_REMINDER,
            entityType: 'Promotion',
            entityId: promo._id,
            runAt: expiresAt,
          }).catch(() => {});
        }
      }
    }
    return { verified: true, eventType, processed: true, idempotent: Boolean(tx?.status === TRANSACTION_STATUSES.COMPLETED) };
  }

  if (eventType === 'payment.failed') {
    if (paymentDoc) {
      await Payment.updateOne(
        {
          _id: paymentDoc._id,
          status: { $ne: PAYMENT_RECORD_STATUSES.SUCCESS },
        },
        {
          $set: {
            status: PAYMENT_RECORD_STATUSES.FAILED,
            razorpayPaymentId: providerPaymentId || paymentDoc.razorpayPaymentId || undefined,
            failureCode: paymentEntity?.error_code || 'GATEWAY_FAILED',
            failureReason: paymentEntity?.error_description || 'Razorpay webhook reported payment failed',
            failedAt: new Date(),
          },
          $addToSet: { webhookEventIds: webhookEventId },
        }
      );
      if (paymentDoc.status === PAYMENT_RECORD_STATUSES.SUCCESS) {
        return { verified: true, eventType, processed: true, idempotent: true, preservedSuccess: true };
      }
      // Keep Order in PENDING_PAYMENT so customer can safely retry via POST /api/payments/create-order
      const orderForFail = await Order.findById(paymentDoc.orderId);
      if (orderForFail && orderForFail.paymentStatus !== PAYMENT_STATUSES.PAID) {
        await createNotification({
          userId: orderForFail.buyerId,
          type: NOTIFICATION_TYPES.PAYMENT_FAILED,
          category: 'PAYMENTS',
          title: `Payment unsuccessful for ${orderForFail.orderNumber}`,
          body: 'Your payment attempt failed. You can retry checkout safely without creating a duplicate order.',
          link: `/buyer/delivery?orderId=${orderForFail._id}`,
          metadata: { orderId: orderForFail._id, paymentId: paymentDoc._id },
        });
      }
      return { verified: true, eventType, processed: true, paymentId: paymentDoc._id };
    }
    if (tx && tx.status === TRANSACTION_STATUSES.PENDING) {
      tx.status = TRANSACTION_STATUSES.FAILED;
      tx.providerPaymentId = providerPaymentId;
      await tx.save();
      if (tx.orderId) {
        const failedOrd = await Order.findOneAndUpdate(
          {
            _id: tx.orderId,
            paymentStatus: PAYMENT_STATUSES.PENDING,
            status: { $ne: ORDER_STATUSES.CANCELLED },
          },
          {
            $set: {
              paymentStatus: PAYMENT_STATUSES.FAILED,
              status: ORDER_STATUSES.CANCELLED,
              cancellationReason: 'Razorpay payment failed',
              paymentExpiresAt: null,
            },
            $push: {
              statusHistory: {
                status: ORDER_STATUSES.CANCELLED,
                note: 'Webhook reported payment failure; inventory restored',
                updatedAt: new Date(),
              },
            },
          },
          { returnDocument: 'after' }
        );
        await ScheduledJob.updateMany(
          { jobType: JOB_TYPES.EXPIRE_UNPAID_ORDER, entityId: tx.orderId, status: 'PENDING' },
          { $set: { status: 'CANCELLED' } }
        );
        if (failedOrd) {
          if (tx.metadata?.couponId) {
            await SellerCoupon.updateOne(
              { _id: tx.metadata.couponId, usedCount: { $gt: 0 } },
              { $inc: { usedCount: -1 } }
            ).catch(() => {});
          }
          await Listing.findByIdAndUpdate(failedOrd.listingId, {
            $inc: { inventoryQuantity: failedOrd.quantity || 1 },
            $set: { status: LISTING_STATUSES.ACTIVE, inventoryStatus: INVENTORY_STATUSES.AVAILABLE },
          });
          await createNotification({
            userId: failedOrd.buyerId,
            type: NOTIFICATION_TYPES.PAYMENT_FAILED,
            category: 'PAYMENTS',
            title: `Payment failed for ${failedOrd.orderNumber}`,
            body: 'Your online payment was declined. Please retry checkout if you still want this item.',
            link: '/buyer/orders',
            metadata: { orderId: failedOrd._id },
          });
        }
      }
      if (tx.deliveryId) {
        await Delivery.findOneAndUpdate(
          {
            _id: tx.deliveryId,
            paymentStatus: { $ne: DELIVERY_PAYMENT_STATUSES.PAID },
          },
          {
            $set: {
              paymentStatus: DELIVERY_PAYMENT_STATUSES.FAILED,
              status: DELIVERY_STATUSES.FAILED,
              failureReason: 'Razorpay delivery payment failed',
            },
            $push: {
              statusHistory: {
                status: DELIVERY_STATUSES.FAILED,
                note: 'Webhook reported delivery payment failure; no rider assigned',
                actorRole: 'SYSTEM',
                createdAt: new Date(),
              },
            },
          }
        );
      }
    }
    return { verified: true, eventType, processed: true };
  }

  if (eventType === 'refund.processed' && tx?.deliveryId) {
    if (tx.status === TRANSACTION_STATUSES.COMPLETED) {
      return { verified: true, eventType, processed: true, idempotent: true };
    }
    const refundAmount = Number(refundEntity.amount || 0) / 100;
    tx.status = TRANSACTION_STATUSES.COMPLETED;
    tx.grossAmount = refundAmount || tx.grossAmount;
    tx.netAmount = -(refundAmount || tx.grossAmount);
    tx.providerPaymentId = providerPaymentId || tx.providerPaymentId;
    tx.providerRefundId = providerRefundId || tx.providerRefundId;
    await tx.save();

    const deliv = await Delivery.findByIdAndUpdate(
      tx.deliveryId,
      {
        $set: {
          status: DELIVERY_STATUSES.REFUNDED,
          paymentStatus: DELIVERY_PAYMENT_STATUSES.REFUNDED,
          refundStatus: 'COMPLETED',
          refundReference: providerRefundId || undefined,
        },
        $push: {
          statusHistory: {
            status: DELIVERY_STATUSES.REFUNDED,
            note: `Razorpay delivery refund completed (${providerRefundId})`,
            actorRole: 'SYSTEM',
            createdAt: new Date(),
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (deliv) {
      await createNotification({
        userId: deliv.buyerId,
        type: NOTIFICATION_TYPES.DELIVERY_CANCELLED,
        category: 'DELIVERY',
        title: `Delivery refund completed (${deliv.bookingNumber})`,
        body: `₹${(refundAmount || tx.grossAmount).toLocaleString('en-IN')} has been refunded.`,
        link: `/buyer/delivery?booking=${deliv._id}`,
        metadata: { deliveryId: deliv._id, refundId: providerRefundId },
      });
    }
    return { verified: true, eventType, processed: true };
  }

  if (eventType === 'refund.processed' && tx?.orderId) {
    if (tx.status === TRANSACTION_STATUSES.COMPLETED) {
      return { verified: true, eventType, processed: true, idempotent: true };
    }

    const refundAmount = Number(refundEntity.amount || 0) / 100;
    tx.status = TRANSACTION_STATUSES.COMPLETED;
    tx.grossAmount = refundAmount || tx.grossAmount;
    tx.netAmount = -(refundAmount || tx.grossAmount);
    tx.providerPaymentId = providerPaymentId || tx.providerPaymentId;
    tx.providerRefundId = providerRefundId || tx.providerRefundId;
    await tx.save();

    const order = await Order.findById(tx.orderId);
    if (order) {
      const completedRefunds = await Transaction.find({
        orderId: order._id,
        type: TRANSACTION_TYPES.REFUND,
        status: TRANSACTION_STATUSES.COMPLETED,
      }).select('grossAmount');
      const refundedTotal = completedRefunds.reduce(
        (sum, refundTx) => sum + Math.max(0, Number(refundTx.grossAmount || 0)),
        0
      );
      const fullyRefunded = refundedTotal >= Number(order.totalAmount || 0);
      order.status = fullyRefunded ? ORDER_STATUSES.REFUNDED : order.status;
      order.paymentStatus = fullyRefunded
        ? PAYMENT_STATUSES.REFUNDED
        : PAYMENT_STATUSES.PARTIALLY_REFUNDED;
      order.statusHistory.push({
        status: fullyRefunded ? ORDER_STATUSES.REFUNDED : ORDER_STATUSES.REFUND_PENDING,
        note: fullyRefunded
          ? `Razorpay refund completed (${providerRefundId})`
          : `Partial Razorpay refund completed (${providerRefundId})`,
        updatedAt: new Date(),
      });
      await order.save();

      if (fullyRefunded) {
        await Transaction.updateOne(
          { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
          { $set: { status: TRANSACTION_STATUSES.REFUNDED } }
        );
      }

      await createNotification({
        userId: order.buyerId,
        type: NOTIFICATION_TYPES.PAYMENT_RECEIVED,
        title: fullyRefunded ? 'Refund completed' : 'Partial refund completed',
        body: `₹${(refundAmount || tx.grossAmount).toLocaleString('en-IN')} refund has been confirmed.`,
        link: '/buyer/orders',
        metadata: { orderId: order._id, refundId: providerRefundId },
      });
    }
    return { verified: true, eventType, processed: true };
  }

  if (eventType === 'refund.failed' && tx?.deliveryId) {
    if (tx.status === TRANSACTION_STATUSES.FAILED) {
      return { verified: true, eventType, processed: true, idempotent: true };
    }
    tx.status = TRANSACTION_STATUSES.FAILED;
    await tx.save();
    await Delivery.updateOne(
      { _id: tx.deliveryId, status: DELIVERY_STATUSES.REFUND_PENDING },
      { $set: { refundStatus: 'FAILED' } }
    );
    return { verified: true, eventType, processed: true };
  }

  if (eventType === 'refund.failed' && tx?.orderId) {
    if (tx.status === TRANSACTION_STATUSES.FAILED) {
      return { verified: true, eventType, processed: true, idempotent: true };
    }
    tx.status = TRANSACTION_STATUSES.FAILED;
    await tx.save();
    const order = await Order.findById(tx.orderId);
    if (order) {
      const completedRefunds = await Transaction.find({
        orderId: order._id,
        type: TRANSACTION_TYPES.REFUND,
        status: TRANSACTION_STATUSES.COMPLETED,
      }).select('grossAmount');
      const refundedBeforeFailure = completedRefunds.reduce(
        (sum, refundTx) => sum + Math.max(0, Number(refundTx.grossAmount || 0)),
        0
      );
      order.paymentStatus =
        refundedBeforeFailure > 0 ? PAYMENT_STATUSES.PARTIALLY_REFUNDED : PAYMENT_STATUSES.PAID;
      if (order.status === ORDER_STATUSES.REFUND_PENDING) {
        order.status = ORDER_STATUSES.CONFIRMED;
      }
      order.statusHistory.push({
        status: order.status,
        note: `Razorpay refund failed (${providerRefundId})`,
        updatedAt: new Date(),
      });
      await order.save();
      await createNotification({
        userId: order.buyerId,
        type: NOTIFICATION_TYPES.PAYMENT_FAILED,
        title: 'Refund request failed',
        body: 'The refund provider rejected the request. Please contact support.',
        link: '/buyer/orders',
        metadata: { orderId: order._id, refundId: providerRefundId },
      });
    }
    return { verified: true, eventType, processed: true };
  }

  return { verified: true, eventType, processed: false };
}

// @desc    List marketplace listing promotion boost plans (seeded lazily on demand)
// @layer   Service
// @access  Public / Admin
// Ye function payment service ke 'listPromotionPlans' operation se related hai — active ya admin-editable ad boost plans return karta hai.
export async function listPromotionPlans(includeInactive = false) {
  await ensureDefaultCatalog();
  const filter = includeInactive ? {} : { isActive: true };
  return PromotionPlan.find(filter).sort({ sortOrder: 1 });
}

// @desc    Update boost plan title, duration, price, boostScore, or active toggle with admin audit log
// @layer   Service
// @access  Private (Admin: MANAGE_FEATURED_ADS)
// Ye function payment service ke 'updatePromotionPlanByAdmin' operation se related hai — admin panel se promotion plan pricing/duration update karta hai.
export async function updatePromotionPlanByAdmin(actor, planKey, updates) {
  await ensureDefaultCatalog();
  const plan = await PromotionPlan.findOne({ key: planKey });
  if (!plan) throw new ApiError(404, 'Promotion plan not found');

  if (updates.title !== undefined) plan.title = updates.title;
  if (updates.tagline !== undefined) plan.tagline = updates.tagline;
  if (updates.durationDays !== undefined) plan.durationDays = updates.durationDays;
  if (updates.price !== undefined) plan.price = updates.price;
  if (updates.boostScore !== undefined) plan.boostScore = updates.boostScore;
  if (updates.benefits !== undefined) plan.benefits = updates.benefits;
  if (updates.badgeLabel !== undefined) plan.badgeLabel = updates.badgeLabel;
  if (updates.isActive !== undefined) plan.isActive = updates.isActive;
  await plan.save();

  await recordAuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'UPDATE_PROMOTION_PLAN',
    entityType: 'PromotionPlan',
    entityId: plan._id,
    metadata: { key: plan.key, price: plan.price, durationDays: plan.durationDays },
  });

  return plan;
}

// @desc    List seller's active and historical listing promotions after expiring overdue boosts
// @layer   Service
// @access  Private (Approved Seller / MANAGE_PROMOTIONS Staff)
// Ye function payment service ke 'listSellerPromotions' operation se related hai — expired promotions sync karke seller ki boost campaigns list karta hai.
export async function listSellerPromotions(sellerId) {
  const now = new Date();
  await Promotion.updateMany(
    { sellerId, status: PROMOTION_STATUSES.ACTIVE, expiresAt: { $lte: now } },
    { $set: { status: PROMOTION_STATUSES.EXPIRED } }
  );

  return Promotion.find({ sellerId })
    .sort({ createdAt: -1 })
    .populate('listingId', 'title price images status category');
}

// @desc    Create a pending Promotion checkout session via Razorpay Orders API or server-signed fallback
// @layer   Service
// @access  Private (Approved Seller / Listing Owner)
// Ye function payment service ke 'initiatePromotionCheckout' operation se related hai — listing boost plan kharidne ke liye Razorpay payment order banata hai.
export async function initiatePromotionCheckout(user, { listingId, planKey }) {
  await ensureDefaultCatalog();
  const [listing, plan] = await Promise.all([
    Listing.findById(listingId),
    PromotionPlan.findOne({ key: planKey, isActive: true }),
  ]);

  if (!listing) throw new ApiError(404, 'Listing not found');
  if (listing.sellerId.toString() !== user._id.toString()) {
    throw new ApiError(403, 'You can only promote your own listings');
  }
  if (![LISTING_STATUSES.ACTIVE, LISTING_STATUSES.PENDING_APPROVAL].includes(listing.status)) {
    throw new ApiError(400, 'Only active or pending listings can be promoted');
  }
  if (!plan) throw new ApiError(404, 'Selected promotion plan is not available');

  const promotion = await Promotion.create({
    sellerId: user._id,
    listingId: listing._id,
    planKey: plan.key,
    planTitle: plan.title,
    durationDays: plan.durationDays,
    price: plan.price,
    boostScore: plan.boostScore,
    benefits: plan.benefits,
    status: PROMOTION_STATUSES.PENDING_PAYMENT,
  });

  const razorpayConfigured = Boolean(env.razorpayKeyId && env.razorpayKeySecret);
  let providerOrderId = `order_sw_${promotion._id.toString().slice(-10)}`;

  if (razorpayConfigured) {
    const authToken = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Math.round(plan.price * 100),
        currency: 'INR',
        receipt: `promo_${promotion._id.toString().slice(-12)}`,
      }),
    });
    if (!rzpRes.ok) {
      throw new ApiError(502, 'Failed to initialize Razorpay order');
    }
    const rzpData = await rzpRes.json();
    providerOrderId = rzpData.id;
  }

  promotion.providerOrderId = providerOrderId;
  await promotion.save();

  const checkoutSignature = signCheckoutToken(
    promotion._id.toString(),
    user._id.toString(),
    plan.price
  );

  return {
    promotion,
    plan,
    checkout: {
      mode: razorpayConfigured ? 'RAZORPAY' : 'PLATFORM_VERIFIED',
      razorpayConfigured,
      razorpayKeyId: razorpayConfigured ? env.razorpayKeyId : undefined,
      providerOrderId,
      amount: plan.price,
      currency: 'INR',
      checkoutSignature,
    },
  };
}

// @desc    Verify Razorpay or HMAC checkout signature, record ledger transaction, and boost listing search rank
// @layer   Service
// @access  Private (Approved Seller / Listing Owner)
// Ye function payment service ke 'verifyAndActivatePromotion' operation se related hai — payment signature verify karke listing par activePromotion boost activate karta hai.
export async function verifyAndActivatePromotion(user, payload) {
  const { promotionId, razorpayOrderId, razorpayPaymentId, razorpaySignature, checkoutSignature } = payload;
  const promotion = await Promotion.findById(promotionId);
  if (!promotion) throw new ApiError(404, 'Promotion checkout session not found');
  if (promotion.sellerId.toString() !== user._id.toString()) {
    throw new ApiError(403, 'Not authorized to verify this promotion');
  }
  if (promotion.status === PROMOTION_STATUSES.ACTIVE) {
    return { promotion };
  }

  const razorpayConfigured = Boolean(env.razorpayKeyId && env.razorpayKeySecret);
  if (razorpayConfigured) {
    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      throw new ApiError(400, 'Razorpay payment verification parameters are required');
    }
    if (!promotion.providerOrderId || promotion.providerOrderId !== razorpayOrderId) {
      throw new ApiError(400, 'Razorpay order ID mismatch for promotion payment');
    }
    const expected = crypto
      .createHmac('sha256', env.razorpayKeySecret)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(razorpaySignature, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new ApiError(400, 'Payment signature verification failed');
    }
    promotion.providerPaymentId = razorpayPaymentId;
  } else {
    if (!checkoutSignature) {
      throw new ApiError(400, 'Server checkout verification signature is required');
    }
    const expected = signCheckoutToken(
      promotion._id.toString(),
      user._id.toString(),
      promotion.price
    );
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(checkoutSignature, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new ApiError(400, 'Invalid checkout verification signature');
    }
    promotion.providerPaymentId = `pay_sw_${crypto.randomBytes(6).toString('hex')}`;
  }

  const startsAt = new Date();
  const expiresAt = new Date(startsAt.getTime() + promotion.durationDays * 24 * 60 * 60 * 1000);

  const tx = await Transaction.create({
    sellerId: user._id,
    promotionId: promotion._id,
    type: TRANSACTION_TYPES.PROMOTION_PAYMENT,
    grossAmount: promotion.price,
    platformFee: 0,
    netAmount: promotion.price,
    status: TRANSACTION_STATUSES.COMPLETED,
    provider: razorpayConfigured ? 'RAZORPAY' : 'PLATFORM',
    providerOrderId: promotion.providerOrderId,
    providerPaymentId: promotion.providerPaymentId,
    verifiedSignature: true,
    reference: `PROMO-${promotion._id.toString().slice(-6).toUpperCase()}`,
    metadata: { planKey: promotion.planKey, planTitle: promotion.planTitle },
  });

  promotion.status = PROMOTION_STATUSES.ACTIVE;
  promotion.startsAt = startsAt;
  promotion.expiresAt = expiresAt;
  promotion.transactionId = tx._id;
  await promotion.save();

  await enqueueScheduledJob({
    jobType: JOB_TYPES.PROMOTION_EXPIRY_REMINDER,
    entityType: 'Promotion',
    entityId: promotion._id,
    runAt: expiresAt,
  }).catch(() => {});

  const listing = await Listing.findByIdAndUpdate(
    promotion.listingId,
    {
      $set: {
        activePromotion: {
          planKey: promotion.planKey,
          planTitle: promotion.planTitle,
          promotionId: promotion._id,
          boostScore: promotion.boostScore,
          expiresAt,
        },
      },
    },
    { returnDocument: 'after' }
  );

  await createNotification({
    userId: user._id,
    type: NOTIFICATION_TYPES.PAYMENT_RECEIVED,
    title: `${promotion.planTitle} activated`,
    body: `"${listing?.title || 'Your listing'}" is boosted until ${expiresAt.toLocaleDateString('en-IN')}.`,
    link: '/seller/promotions',
    metadata: { promotionId: promotion._id, listingId: promotion.listingId },
  });

  return { promotion, listing, transaction: tx };
}


async function verifyRazorpayGatewayStatus(razorpayPaymentId, expectedOrderId, expectedAmountPaise) {
  const shouldFetch = Boolean(env.razorpayKeyId && env.razorpayKeySecret) && env.razorpayVerifyFetch;
  if (!shouldFetch) return { checked: false, status: 'skipped_in_test' };

  const auth = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
  const res = await fetch(`https://api.razorpay.com/v1/payments/${razorpayPaymentId}`, {
    method: 'GET',
    headers: { Authorization: `Basic ${auth}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new ApiError(502, 'Could not verify payment status with Razorpay gateway');
  }
  const data = await res.json();
  if (!['captured', 'authorized'].includes(data.status)) {
    throw new ApiError(400, `Gateway payment is in "${data.status}" state and not completed`);
  }
  if (expectedOrderId && data.order_id && data.order_id !== expectedOrderId) {
    throw new ApiError(400, 'Razorpay gateway payment order mismatch');
  }
  if (expectedAmountPaise && Number(data.amount) && Number(data.amount) !== Number(expectedAmountPaise)) {
    throw new ApiError(400, 'Razorpay payment amount mismatch detected');
  }
  return { checked: true, status: data.status };
}

async function ensureAndDispatchSwayyslDeliveryForPaidOrder(order, razorpayOrderId, razorpayPaymentId) {
  if (order.deliveryMethod !== DELIVERY_METHODS.SWAYYSL_DELIVERY) {
    return null;
  }

  let delivery = order.deliveryId ? await Delivery.findById(order.deliveryId) : null;
  const reqDoc = order.deliveryRequestId
    ? await DeliveryRequest.findById(order.deliveryRequestId)
    : await DeliveryRequest.findOne({ orderId: order._id, deliveryMethod: DELIVERY_METHODS.SWAYYSL_DELIVERY }).sort({
        createdAt: -1,
      });

  if (!delivery && reqDoc && reqDoc.serviceable && reqDoc.vehicleCategory) {
    const listing = await Listing.findById(order.listingId);
    const quoteSummary = listing
      ? await buildDeliveryQuotations({
          listing,
          productAmount: order.itemPrice,
          quantity: order.quantity || 1,
          pickup: {
            city: reqDoc.pickupAddress?.city,
            pincode: reqDoc.pickupAddress?.postalCode,
            lat: reqDoc.pickupCoordinates?.lat,
            lng: reqDoc.pickupCoordinates?.lng,
          },
          dropoff: {
            city: reqDoc.deliveryAddress?.city,
            pincode: reqDoc.deliveryAddress?.postalCode,
            lat: reqDoc.deliveryCoordinates?.lat,
            lng: reqDoc.deliveryCoordinates?.lng,
          },
          deliverySpeed: reqDoc.deliverySpeed,
        })
      : null;

    const chosenQuote = quoteSummary?.quotes?.find((q) => q.vehicleType === reqDoc.vehicleCategory);
    const pickupOtp = generateNumericOtp(6);
    const deliveryOtp = generateNumericOtp(6);
    const bookingNumber = `DEL-${Date.now().toString().slice(-6)}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    delivery = await Delivery.create({
      bookingNumber,
      orderId: order._id,
      listingId: order.listingId,
      buyerId: order.buyerId,
      sellerId: order.sellerId,
      deliveryMethod: DELIVERY_METHODS.SWAYYSL_DELIVERY,
      vehicleType: reqDoc.preferredVehicle || reqDoc.vehicleCategory,
      preferredVehicle: reqDoc.preferredVehicle || reqDoc.vehicleCategory,
      approvedVehicle: reqDoc.approvedVehicle || reqDoc.vehicleCategory,
      quotation: {
        distanceKm: Number(chosenQuote?.distanceKm ?? reqDoc.distanceKm ?? 5),
        estimatedMinutes: Math.max(10, Number(chosenQuote?.estimatedMinutes ?? 45)),
        baseFare: Number(chosenQuote?.baseFare ?? reqDoc.deliveryCharge ?? 0),
        distanceCharge: Number(chosenQuote?.distanceCharge ?? 0),
        handlingCharge: Number(chosenQuote?.handlingCharge ?? reqDoc.handlingFee ?? 0),
        waitingCharge: Number(chosenQuote?.waitingCharge ?? 0),
        taxAmount: Number(chosenQuote?.taxAmount ?? reqDoc.taxAmount ?? 0),
        deliveryTotal: Number(chosenQuote?.deliveryTotal ?? Number(reqDoc.deliveryCharge || 0) + Number(reqDoc.taxAmount || 0)),
        productAmount: Number(order.itemPrice || 0),
        grandTotal: Number(order.totalAmount || 0),
        quotedAt: new Date(),
        expiresAt: new Date(Date.now() + 2 * 3600000),
      },
      pickup: {
        contactName: reqDoc.pickupAddress?.fullName || 'SWAYYSL Seller',
        maskedPhone: reqDoc.pickupAddress?.phone || 'Hidden',
        addressLine: reqDoc.pickupAddress?.addressLine || reqDoc.pickupAddress?.city || 'Pickup Location',
        city: reqDoc.pickupAddress?.city || 'Indore',
        state: reqDoc.pickupAddress?.state || '',
        pincode: reqDoc.pickupAddress?.postalCode || '',
        lat: Number(reqDoc.pickupCoordinates?.lat ?? quoteSummary?.pickup?.lat ?? 22.7196),
        lng: Number(reqDoc.pickupCoordinates?.lng ?? quoteSummary?.pickup?.lng ?? 75.8577),
      },
      dropoff: {
        fullName: reqDoc.deliveryAddress?.fullName || order.shippingAddress?.fullName || 'Buyer',
        maskedPhone: reqDoc.deliveryAddress?.phone || order.shippingAddress?.maskedPhone || 'Hidden',
        addressLine: reqDoc.deliveryAddress?.addressLine || order.shippingAddress?.line1 || 'Drop-off Address',
        city: reqDoc.deliveryAddress?.city || order.shippingAddress?.city || 'Indore',
        state: reqDoc.deliveryAddress?.state || order.shippingAddress?.state || '',
        pincode: reqDoc.deliveryAddress?.postalCode || order.shippingAddress?.pincode || '',
        lat: Number(reqDoc.deliveryCoordinates?.lat ?? quoteSummary?.dropoff?.lat ?? 22.7256),
        lng: Number(reqDoc.deliveryCoordinates?.lng ?? quoteSummary?.dropoff?.lng ?? 75.8657),
      },
      paymentStatus: DELIVERY_PAYMENT_STATUSES.PAID,
      paymentMethod: 'RAZORPAY',
      razorpayOrderId,
      razorpayPaymentId,
      paidAmount: Number(order.totalAmount || 0),
      paidAt: new Date(),
      pickupOtpHash: hashOtp(pickupOtp),
      pickupOtpPreview: pickupOtp,
      pickupOtpExpiresAt: new Date(Date.now() + 72 * 3600000),
      deliveryOtpHash: hashOtp(deliveryOtp),
      deliveryOtpPreview: deliveryOtp,
      deliveryOtpExpiresAt: new Date(Date.now() + 72 * 3600000),
      status: DELIVERY_STATUSES.DELIVERY_REQUESTED,
      sellerReviewStatus: 'PENDING_REVIEW',
      statusHistory: [
        {
          status: DELIVERY_STATUSES.DELIVERY_REQUESTED,
          note: `Razorpay payment verified (${razorpayPaymentId}); awaiting Seller review & Delivery Boy assignment`,
          actorRole: 'SYSTEM',
        },
      ],
    });

    await Order.updateOne({ _id: order._id }, { $set: { deliveryId: delivery._id } });
    if (reqDoc) {
      await DeliveryRequest.updateOne(
        { _id: reqDoc._id },
        {
          $set: {
            deliveryBookingId: delivery._id,
            deliveryId: delivery._id,
            deliveryStatus: DELIVERY_REQUEST_STATUSES.DELIVERY_REQUESTED,
          },
        }
      );
    }
  } else if (delivery && delivery.paymentStatus !== DELIVERY_PAYMENT_STATUSES.PAID) {
    delivery = await Delivery.findByIdAndUpdate(
      delivery._id,
      {
        $set: {
          paymentStatus: DELIVERY_PAYMENT_STATUSES.PAID,
          razorpayOrderId: delivery.razorpayOrderId || razorpayOrderId,
          razorpayPaymentId,
          paidAmount: Number(order.totalAmount || delivery.quotation?.grandTotal || 0),
          paidAt: new Date(),
          status: DELIVERY_STATUSES.DELIVERY_REQUESTED,
          sellerReviewStatus: 'PENDING_REVIEW',
        },
        $push: {
          statusHistory: {
            status: DELIVERY_STATUSES.DELIVERY_REQUESTED,
            note: `Order Razorpay payment confirmed (${razorpayPaymentId}); awaiting Seller review & Delivery Boy assignment`,
            actorRole: 'SYSTEM',
            createdAt: new Date(),
          },
        },
      },
      { returnDocument: 'after' }
    );
  }

  if (delivery && !delivery.riderId) {
    await createNotification({
      userId: order.sellerId,
      type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
      category: 'DELIVERY',
      title: `New Delivery Request (${delivery.bookingNumber})`,
      body: `Customer selected ${delivery.vehicleType}. Review request and assign a Delivery Boy.`,
      link: '/seller/deliveries',
      metadata: { deliveryId: delivery._id, orderId: order._id },
    }).catch(() => {});
  }
  return delivery;
}

// @desc    Atomically mark Payment SUCCESS, confirm Order, sync Deal & Listing inventory, and dispatch SWAYYSL rider if applicable
// @layer   Service Helper
// @access  Internal
// Ye shared idempotent helper verify payment aur webhook capture dono ke liye single source of truth banke order confirm aur delivery trigger karta hai.
export async function finalizePaidMarketplaceOrder({
  order,
  paymentDoc,
  razorpayOrderId,
  razorpayPaymentId,
  razorpaySignature = '',
  actorId = null,
  webhookEventId = '',
  note = '',
}) {
  if (
    order.paymentStatus === PAYMENT_STATUSES.PAID &&
    paymentDoc?.status === PAYMENT_RECORD_STATUSES.SUCCESS
  ) {
    if (webhookEventId && paymentDoc) {
      await Payment.updateOne(
        { _id: paymentDoc._id },
        { $addToSet: { webhookEventIds: webhookEventId } }
      );
    }
    return { alreadyVerified: true, order, payment: paymentDoc };
  }

  const now = new Date();
  let updatedPayment = paymentDoc;
  if (paymentDoc) {
    updatedPayment = await Payment.findOneAndUpdate(
      { _id: paymentDoc._id, status: { $ne: PAYMENT_RECORD_STATUSES.SUCCESS } },
      {
        $set: {
          status: PAYMENT_RECORD_STATUSES.SUCCESS,
          razorpayOrderId: razorpayOrderId || paymentDoc.razorpayOrderId,
          razorpayPaymentId,
          ...(razorpaySignature ? { razorpaySignature } : {}),
          verifiedAt: now,
          paidAt: now,
        },
        ...(webhookEventId ? { $addToSet: { webhookEventIds: webhookEventId } } : {}),
      },
      { returnDocument: 'after' }
    );
    if (!updatedPayment) {
      updatedPayment = await Payment.findById(paymentDoc._id);
    }
  }

  const nextStatus = [
    ORDER_STATUSES.AWAITING_DELIVERY_SELECTION,
    ORDER_STATUSES.PENDING_PAYMENT,
    ORDER_STATUSES.NEW,
  ].includes(order.status)
    ? ORDER_STATUSES.CONFIRMED
    : order.status;

  const updatedOrder = await Order.findOneAndUpdate(
    {
      _id: order._id,
      paymentStatus: { $ne: PAYMENT_STATUSES.PAID },
      status: { $nin: [ORDER_STATUSES.CANCELLED, ORDER_STATUSES.REJECTED, ORDER_STATUSES.REFUNDED] },
    },
    {
      $set: {
        paymentStatus: PAYMENT_STATUSES.PAID,
        paymentMethod: 'RAZORPAY',
        paymentReference: razorpayPaymentId,
        status: nextStatus,
        paymentExpiresAt: null,
      },
      $push: {
        statusHistory: {
          status: nextStatus,
          note: note || `Razorpay payment verified (${razorpayPaymentId})`,
          ...(actorId ? { actorId } : {}),
          updatedAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  const effectiveOrder = updatedOrder || (await Order.findById(order._id));
  if (!updatedOrder && effectiveOrder?.paymentStatus !== PAYMENT_STATUSES.PAID) {
    throw new ApiError(409, 'Order state changed before payment confirmation could complete');
  }

  await ScheduledJob.updateMany(
    { jobType: JOB_TYPES.EXPIRE_UNPAID_ORDER, entityId: order._id, status: 'PENDING' },
    { $set: { status: 'CANCELLED' } }
  );

  await Transaction.updateOne(
    { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
    {
      $set: {
        provider: 'RAZORPAY',
        providerOrderId: razorpayOrderId,
        providerPaymentId: razorpayPaymentId,
        verifiedSignature: true,
        grossAmount: effectiveOrder.totalAmount,
        netAmount: Math.max(0, Number(effectiveOrder.totalAmount || 0) - Number(effectiveOrder.platformFee || 0)),
        status: TRANSACTION_STATUSES.COMPLETED,
      },
    }
  );

  if (order.dealId) {
    await Deal.updateOne(
      {
        _id: order.dealId,
        status: {
          $in: [
            DEAL_STATUSES.CUSTOMER_PROCEEDING,
            DEAL_STATUSES.ORDER_CREATED,
            DEAL_STATUSES.PAYMENT_PENDING,
            DEAL_STATUSES.SELLER_CONFIRMED,
            DEAL_STATUSES.CONFIRMED,
          ],
        },
      },
      { $set: { status: DEAL_STATUSES.PAYMENT_CONFIRMED } }
    );
  }

  const soldListing = await Listing.findOneAndUpdate(
    {
      _id: order.listingId,
      inventoryQuantity: { $lte: 0 },
      status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
    },
    {
      $set: { status: LISTING_STATUSES.SOLD, inventoryStatus: INVENTORY_STATUSES.SOLD, soldAt: now },
      $push: {
        statusHistory: {
          status: LISTING_STATUSES.SOLD,
          actorRole: 'SYSTEM',
          reason: 'Order payment captured via Razorpay',
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (soldListing) {
    await ScheduledJob.updateMany(
      {
        jobType: { $in: [JOB_TYPES.EXPIRE_LISTING, JOB_TYPES.EXPIRY_REMINDER] },
        entityId: soldListing._id,
        status: 'PENDING',
      },
      { $set: { status: 'CANCELLED' } }
    ).catch(() => {});
  }

  const dispatchedDelivery = await ensureAndDispatchSwayyslDeliveryForPaidOrder(
    effectiveOrder,
    razorpayOrderId,
    razorpayPaymentId
  );

  await Promise.all([
    createNotification({
      userId: order.sellerId,
      type: NOTIFICATION_TYPES.PAYMENT_RECEIVED,
      category: 'PAYMENTS',
      title: `Payment confirmed for ${effectiveOrder.orderNumber}`,
      body: `Verified payment of ₹${Number(effectiveOrder.totalAmount || 0).toLocaleString('en-IN')} received.`,
      link: '/seller/orders',
      metadata: { orderId: effectiveOrder._id, paymentId: updatedPayment?._id },
    }),
    createNotification({
      userId: order.buyerId,
      type: NOTIFICATION_TYPES.ORDER_CONFIRMED,
      category: 'ORDERS',
      title: `Order confirmed: ${effectiveOrder.orderNumber}`,
      body: `Your payment of ₹${Number(effectiveOrder.totalAmount || 0).toLocaleString('en-IN')} succeeded.`,
      link: `/buyer/delivery?orderId=${effectiveOrder._id}`,
      metadata: { orderId: effectiveOrder._id, paymentId: updatedPayment?._id },
    }),
  ]);

  emitToUser(order.sellerId, 'order:updated', {
    orderId: effectiveOrder._id,
    status: effectiveOrder.status,
    paymentStatus: effectiveOrder.paymentStatus,
  });
  emitToUser(order.buyerId, 'order:updated', {
    orderId: effectiveOrder._id,
    status: effectiveOrder.status,
    paymentStatus: effectiveOrder.paymentStatus,
  });
  emitToUser(order.buyerId, 'payment:updated', {
    orderId: effectiveOrder._id,
    paymentId: updatedPayment?._id,
    status: PAYMENT_RECORD_STATUSES.SUCCESS,
  });
  emitAdminEvent('payment:captured', {
    orderId: effectiveOrder._id,
    orderNumber: effectiveOrder.orderNumber,
    amount: effectiveOrder.totalAmount,
    paymentId: updatedPayment?._id,
  });

  return {
    verified: true,
    alreadyVerified: Boolean(!updatedOrder),
    order: await Order.findById(effectiveOrder._id),
    payment: updatedPayment,
    delivery: dispatchedDelivery,
  };
}

// @desc    Create Razorpay Test Mode order using server-calculated payable amount and track attempt in Payment model
// @layer   Service
// @access  Private (Order Buyer)
// Ye function backend par Razorpay order generate karke Payment collection mein attempt record karta hai (frontend amount kabhi trust nahi karta).
export async function createRazorpayPaymentOrder(buyerUser, payload = {}) {
  const { orderId, confirmUpdatedCharges = false, paymentPreference, method = 'RAZORPAY' } = payload;
  if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
    throw new ApiError(400, 'A valid orderId is required to create a payment order');
  }

  let order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerUser._id.toString()) {
    throw new ApiError(403, 'Not authorized to initiate payment for this order');
  }
  if (
    [ORDER_STATUSES.CANCELLED, ORDER_STATUSES.REJECTED, ORDER_STATUSES.REFUNDED, ORDER_STATUSES.DELIVERED].includes(
      order.status
    )
  ) {
    throw new ApiError(400, `Cannot pay for an order in ${order.status} status`);
  }
  if (order.paymentStatus === PAYMENT_STATUSES.PAID) {
    const paidPayment = await Payment.findOne({
      orderId: order._id,
      status: PAYMENT_RECORD_STATUSES.SUCCESS,
    }).sort({ createdAt: -1 });
    return { alreadyPaid: true, order, payment: paidPayment };
  }

  // Ensure delivery arrangement and authoritative checkout summary are verified before calling Razorpay
  const { prepareFinalCheckout } = await import('./order.service.js');
  const checkoutRes = await prepareFinalCheckout(buyerUser, {
    orderId: order._id.toString(),
    confirmUpdatedCharges,
    paymentPreference,
    couponCode: payload.couponCode,
  });
  order = checkoutRes.order;

  if (!env.razorpayKeyId || !env.razorpayKeySecret) {
    throw new ApiError(
      400,
      'Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on backend'
    );
  }

  const amount = Math.max(1, Math.round(Number(order.totalAmount || 0)));
  const amountPaise = Math.round(amount * 100);

  const existingOpenAttempt = await Payment.findOne({
    orderId: order._id,
    status: { $in: [PAYMENT_RECORD_STATUSES.CREATED, PAYMENT_RECORD_STATUSES.PENDING] },
    amountPaise,
  }).sort({ attemptNumber: -1 });

  if (existingOpenAttempt?.razorpayOrderId && !payload.forceNewAttempt) {
    return {
      razorpayConfigured: true,
      mode: 'RAZORPAY',
      keyId: env.razorpayKeyId,
      razorpayKeyId: env.razorpayKeyId,
      razorpayOrderId: existingOpenAttempt.razorpayOrderId,
      orderId: order._id,
      orderNumber: order.orderNumber,
      paymentId: existingOpenAttempt._id,
      paymentNumber: existingOpenAttempt.paymentNumber,
      attemptNumber: existingOpenAttempt.attemptNumber,
      amount,
      amountPaise,
      currency: 'INR',
      receipt: existingOpenAttempt.receipt,
      payment: existingOpenAttempt,
      idempotent: true,
    };
  }

  const priorAttempts = await Payment.countDocuments({ orderId: order._id });
  const attemptNumber = priorAttempts + 1;
  const receipt = `${order.orderNumber}-A${attemptNumber}`.slice(0, 40);

  const authToken = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
  const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt,
      notes: {
        orderId: order._id.toString(),
        orderNumber: order.orderNumber,
        attemptNumber: String(attemptNumber),
      },
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!rzpRes.ok) {
    throw new ApiError(502, 'Failed to create Razorpay payment order');
  }
  const rzpData = await rzpRes.json();
  if (!rzpData?.id) {
    throw new ApiError(502, 'Invalid response received from Razorpay order API');
  }

  const paymentNumber = `PAY-${Date.now().toString().slice(-6)}-${crypto
    .randomBytes(2)
    .toString('hex')
    .toUpperCase()}`;

  const paymentDoc = await Payment.create({
    paymentNumber,
    orderId: order._id,
    dealId: order.dealId || null,
    deliveryRequestId: order.deliveryRequestId || null,
    listingId: order.listingId,
    buyerId: buyerUser._id,
    sellerId: order.sellerId,
    attemptNumber,
    amount,
    amountPaise,
    currency: 'INR',
    method: String(paymentPreference || method || 'RAZORPAY').toUpperCase(),
    status: PAYMENT_RECORD_STATUSES.CREATED,
    razorpayOrderId: rzpData.id,
    receipt,
    idempotencyKey: payload.idempotencyKey || `${order._id.toString()}:attempt:${attemptNumber}`,
  });

  await Transaction.updateOne(
    { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
    {
      $set: {
        provider: 'RAZORPAY',
        providerOrderId: rzpData.id,
        grossAmount: amount,
        netAmount: Math.max(0, amount - Number(order.platformFee || 0)),
      },
    }
  );

  if (order.dealId) {
    await Deal.updateOne(
      {
        _id: order.dealId,
        status: { $in: [DEAL_STATUSES.ORDER_CREATED, DEAL_STATUSES.CUSTOMER_PROCEEDING] },
      },
      { $set: { status: DEAL_STATUSES.PAYMENT_PENDING } }
    );
  }

  return {
    razorpayConfigured: true,
    mode: 'RAZORPAY',
    keyId: env.razorpayKeyId,
    razorpayKeyId: env.razorpayKeyId,
    razorpayOrderId: rzpData.id,
    orderId: order._id,
    orderNumber: order.orderNumber,
    paymentId: paymentDoc._id,
    paymentNumber: paymentDoc.paymentNumber,
    attemptNumber,
    amount,
    amountPaise,
    currency: 'INR',
    receipt,
    payment: paymentDoc,
  };
}

// @desc    Cryptographically verify Razorpay payment signature (HMAC SHA256), guard replays & confirm Order
// @layer   Service
// @access  Private (Order Buyer)
// Ye function customer ke payment callback par HMAC SHA256 signature verify karke replay protection aur order confirmation karta hai.
export async function verifyRazorpayOrderPayment(buyerUser, payload = {}) {
  const razorpayOrderId = payload.razorpayOrderId || payload.razorpay_order_id;
  const razorpayPaymentId = payload.razorpayPaymentId || payload.razorpay_payment_id;
  const razorpaySignature = payload.razorpaySignature || payload.razorpay_signature;

  if (!env.razorpayKeyId || !env.razorpayKeySecret) {
    throw new ApiError(400, 'Razorpay credentials are not configured on backend');
  }
  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    throw new ApiError(400, 'razorpayOrderId, razorpayPaymentId, and razorpaySignature are required');
  }

  let paymentDoc = await Payment.findOne({ razorpayOrderId });
  if (!paymentDoc && payload.paymentId && mongoose.Types.ObjectId.isValid(payload.paymentId)) {
    paymentDoc = await Payment.findById(payload.paymentId);
  }

  const targetOrderId = paymentDoc?.orderId || payload.orderId;
  if (!targetOrderId || !mongoose.Types.ObjectId.isValid(targetOrderId)) {
    throw new ApiError(404, 'Matching payment or order session not found');
  }

  const order = await Order.findById(targetOrderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerUser._id.toString()) {
    throw new ApiError(403, 'Not authorized to verify this payment');
  }

  if (
    paymentDoc &&
    paymentDoc.razorpayOrderId &&
    paymentDoc.razorpayOrderId !== razorpayOrderId
  ) {
    throw new ApiError(400, 'Razorpay order ID mismatch for this payment session');
  }

  // Prevent replay of a Razorpay payment ID already claimed on another order
  const replayedPayment = await Payment.findOne({
    razorpayPaymentId,
    orderId: { $ne: order._id },
    status: PAYMENT_RECORD_STATUSES.SUCCESS,
  });
  if (replayedPayment) {
    throw new ApiError(409, 'This Razorpay payment reference has already been consumed on another order');
  }

  // Idempotent return when already verified on same order/payment
  if (
    order.paymentStatus === PAYMENT_STATUSES.PAID &&
    paymentDoc?.status === PAYMENT_RECORD_STATUSES.SUCCESS
  ) {
    return { verified: true, alreadyVerified: true, order, payment: paymentDoc };
  }

  if ([ORDER_STATUSES.CANCELLED, ORDER_STATUSES.REJECTED, ORDER_STATUSES.REFUNDED].includes(order.status)) {
    throw new ApiError(400, `Cannot verify payment for closed order (${order.status})`);
  }

  const expected = crypto
    .createHmac('sha256', env.razorpayKeySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');
  const incomingBuf = Buffer.from(String(razorpaySignature), 'hex');
  if (expectedBuf.length !== incomingBuf.length || !crypto.timingSafeEqual(expectedBuf, incomingBuf)) {
    if (paymentDoc) {
      await Payment.updateOne(
        { _id: paymentDoc._id, status: { $ne: PAYMENT_RECORD_STATUSES.SUCCESS } },
        {
          $set: {
            status: PAYMENT_RECORD_STATUSES.FAILED,
            failureCode: 'SIGNATURE_MISMATCH',
            failureReason: 'Invalid Razorpay payment signature',
            failedAt: new Date(),
          },
        }
      );
    }
    throw new ApiError(400, 'Invalid Razorpay payment signature');
  }

  await verifyRazorpayGatewayStatus(
    razorpayPaymentId,
    razorpayOrderId,
    paymentDoc?.amountPaise || Math.round(order.totalAmount * 100)
  );

  return finalizePaidMarketplaceOrder({
    order,
    paymentDoc,
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    actorId: buyerUser._id,
    note: `Online payment verified via Razorpay (${razorpayPaymentId})`,
  });
}

// @desc    Mark a failed Payment attempt as FAILED without erasing Order or overwriting any SUCCESS attempt
// @layer   Service
// @access  Private (Order Buyer)
// Ye function failed payment attempt ko record karta hai taaki customer same order par safe retry kar sake bina duplicate order banaye.
export async function recordRazorpayPaymentFailure(buyerUser, payload = {}) {
  const { orderId, paymentId, razorpayOrderId, razorpayPaymentId, code = '', reason = '' } = payload;

  let paymentDoc = null;
  if (paymentId && mongoose.Types.ObjectId.isValid(paymentId)) {
    paymentDoc = await Payment.findById(paymentId);
  } else if (razorpayOrderId) {
    paymentDoc = await Payment.findOne({ razorpayOrderId });
  } else if (orderId && mongoose.Types.ObjectId.isValid(orderId)) {
    paymentDoc = await Payment.findOne({ orderId }).sort({ attemptNumber: -1 });
  }

  const resolvedOrderId = paymentDoc?.orderId || orderId;
  if (!resolvedOrderId || !mongoose.Types.ObjectId.isValid(resolvedOrderId)) {
    throw new ApiError(404, 'Order or payment attempt not found');
  }

  const order = await Order.findById(resolvedOrderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerUser._id.toString()) {
    throw new ApiError(403, 'Not authorized to update this payment attempt');
  }
  if (order.paymentStatus === PAYMENT_STATUSES.PAID || paymentDoc?.status === PAYMENT_RECORD_STATUSES.SUCCESS) {
    return {
      alreadyPaid: true,
      preservedSuccess: true,
      order,
      payment: paymentDoc,
    };
  }

  if (paymentDoc) {
    paymentDoc = await Payment.findOneAndUpdate(
      { _id: paymentDoc._id, status: { $ne: PAYMENT_RECORD_STATUSES.SUCCESS } },
      {
        $set: {
          status: PAYMENT_RECORD_STATUSES.FAILED,
          ...(razorpayPaymentId ? { razorpayPaymentId } : {}),
          failureCode: String(code || 'PAYMENT_FAILED').trim(),
          failureReason: String(reason || 'Payment failed or cancelled by customer').trim(),
          failedAt: new Date(),
        },
      },
      { returnDocument: 'after' }
    );
  }

  // Keep order PENDING_PAYMENT & preserve checkoutSummary so retry uses the same Order without duplicates
  order.statusHistory.push({
    status: order.status,
    note: String(reason || 'Payment attempt failed; order preserved for safe retry').trim(),
    actorId: buyerUser._id,
    updatedAt: new Date(),
  });
  await order.save();

  emitToUser(order.buyerId, 'payment:updated', {
    orderId: order._id,
    paymentId: paymentDoc?._id,
    status: PAYMENT_RECORD_STATUSES.FAILED,
  });

  return {
    failed: true,
    retryAllowed: true,
    order,
    payment: paymentDoc,
  };
}

// @desc    Fetch single Payment attempt strictly for Buyer, Seller, or Admin
// @layer   Service
// @access  Private (Participant / Admin)
// Ye function participant ownership validate karke specific Payment record return karta hai.
export async function getAuthorizedPaymentById(paymentId, actorUser, sellerTenantId = null) {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) {
    throw new ApiError(400, 'Invalid paymentId');
  }
  const payment = await Payment.findById(paymentId)
    .populate('orderId', 'orderNumber status paymentStatus deliveryMethod totalAmount checkoutSummary')
    .populate('listingId', 'title price images category')
    .populate('buyerId', 'name email')
    .populate('sellerId', 'name email');
  if (!payment) throw new ApiError(404, 'Payment record not found');

  const uid = actorUser._id.toString();
  const isBuyer = payment.buyerId._id.toString() === uid;
  const isSeller =
    payment.sellerId._id.toString() === (sellerTenantId ? sellerTenantId.toString() : uid);
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(actorUser.role);
  if (!isBuyer && !isSeller && !isAdmin) {
    throw new ApiError(403, 'Not authorized to view this payment');
  }
  return payment;
}

// @desc    List chronological payment attempts belonging to a customer
// @layer   Service
// @access  Private (Buyer)
// Ye function customer ke saare Razorpay payment attempts, success aur retry failures list karta hai.
export async function listBuyerPayments(buyerId) {
  return Payment.find({ buyerId })
    .sort({ createdAt: -1 })
    .populate('orderId', 'orderNumber status paymentStatus deliveryMethod totalAmount')
    .populate('listingId', 'title price images');
}
