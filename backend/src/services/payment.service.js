import crypto from 'node:crypto';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import {
  Delivery,
  DELIVERY_PAYMENT_STATUSES,
  DELIVERY_STATUSES,
} from '../models/Delivery.js';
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
  if (!signature) {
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

  if (!providerOrderId && !providerPaymentId) {
    return { verified: true, eventType, processed: false };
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
                status: DELIVERY_STATUSES.PAYMENT_COMPLETED,
              },
              $push: {
                statusHistory: {
                  status: DELIVERY_STATUSES.PAYMENT_COMPLETED,
                  note: `Webhook verified delivery payment (${providerPaymentId})`,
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
            const { dispatchDeliveryToNextRider } = await import('./deliveryAssignment.service.js');
            await dispatchDeliveryToNextRider(deliv._id);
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
    }
    return { verified: true, eventType, processed: true, idempotent: Boolean(tx?.status === TRANSACTION_STATUSES.COMPLETED) };
  }

  if (eventType === 'payment.failed') {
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
      order.paymentStatus = PAYMENT_STATUSES.PAID;
      if (refundedBeforeFailure > 0) {
        order.paymentStatus = PAYMENT_STATUSES.PARTIALLY_REFUNDED;
      }
      order.statusHistory.push({
        status: ORDER_STATUSES.CANCELLED,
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
