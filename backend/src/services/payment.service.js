import crypto from 'node:crypto';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { Seller } from '../models/Seller.js';
import { Promotion, PROMOTION_STATUSES } from '../models/Promotion.js';
import { PromotionPlan } from '../models/PromotionPlan.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { ensureDefaultCatalog } from '../config/seedDefaults.js';
import { createNotification } from './notification.service.js';
import { ensureSellerProfileForUser } from './seller.service.js';
import { recordAuditLog } from './audit.service.js';

function signCheckoutToken(promotionId, sellerId, amount) {
  return crypto
    .createHmac('sha256', env.jwtSecret)
    .update(`${promotionId}:${sellerId}:${amount}`)
    .digest('hex');
}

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

export async function requestSellerPayout(user, { amount, method }) {
  const seller = await ensureSellerProfileForUser(user);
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
  const providerOrderId = paymentEntity.order_id || refundEntity.order_id || '';
  const providerPaymentId = paymentEntity.id || refundEntity.payment_id || '';

  if (!providerOrderId && !providerPaymentId) {
    return { verified: true, eventType, processed: false };
  }

  // Locate linked order or promotion transaction idempotently
  let tx = null;
  if (providerPaymentId) {
    tx = await Transaction.findOne({ providerPaymentId });
  }
  if (!tx && providerOrderId) {
    tx = await Transaction.findOne({ providerOrderId });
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
        await Order.updateOne(
          { _id: tx.orderId, paymentStatus: { $ne: PAYMENT_STATUSES.REFUNDED } },
          { $set: { paymentStatus: PAYMENT_STATUSES.PAID } }
        );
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
        }
      }
    } else if (providerOrderId) {
      const promo = await Promotion.findOne({ providerOrderId });
      if (promo && promo.status === PROMOTION_STATUSES.PENDING_PAYMENT) {
        const startsAt = new Date();
        const expiresAt = new Date(startsAt.getTime() + promo.durationDays * 86400000);
        await Promotion.findOneAndUpdate(
          { _id: promo._id, status: PROMOTION_STATUSES.PENDING_PAYMENT },
          { $set: { status: PROMOTION_STATUSES.ACTIVE, startsAt, expiresAt, providerPaymentId } }
        );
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
        await Order.updateOne(
          { _id: tx.orderId, paymentStatus: PAYMENT_STATUSES.PENDING },
          { $set: { paymentStatus: PAYMENT_STATUSES.FAILED } }
        );
      }
    }
    return { verified: true, eventType, processed: true };
  }

  if (eventType === 'refund.processed' && tx?.orderId) {
    const order = await Order.findById(tx.orderId);
    if (order && order.paymentStatus !== PAYMENT_STATUSES.REFUNDED) {
      order.status = ORDER_STATUSES.REFUNDED;
      order.paymentStatus = PAYMENT_STATUSES.REFUNDED;
      await order.save();
      await Transaction.updateOne({ _id: tx._id }, { $set: { status: TRANSACTION_STATUSES.REFUNDED } });
      const dupRef = await Transaction.findOne({ orderId: order._id, type: TRANSACTION_TYPES.REFUND });
      if (!dupRef) {
        await Transaction.create({
          sellerId: order.sellerId,
          orderId: order._id,
          type: TRANSACTION_TYPES.REFUND,
          grossAmount: order.totalAmount,
          platformFee: 0,
          netAmount: -order.totalAmount,
          status: TRANSACTION_STATUSES.COMPLETED,
          provider: 'RAZORPAY',
          providerPaymentId,
          reference: `WH-REF-${order.orderNumber}`,
        });
      }
    }
    return { verified: true, eventType, processed: true };
  }

  return { verified: true, eventType, processed: false };
}

export async function listPromotionPlans(includeInactive = false) {
  await ensureDefaultCatalog();
  const filter = includeInactive ? {} : { isActive: true };
  return PromotionPlan.find(filter).sort({ sortOrder: 1 });
}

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
    { new: true }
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
