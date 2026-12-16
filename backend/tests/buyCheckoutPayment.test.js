import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import request from 'supertest';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_buy_checkout_payment_suite';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_for_buy_checkout_payment_suite';
process.env.RAZORPAY_VERIFY_FETCH = 'false';

const { default: app } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');
const { User, USER_ROLES, SELLER_STATUSES } = await import('../src/models/User.js');
const { Seller, SELLER_APPROVAL_STATUSES } = await import('../src/models/Seller.js');
const { AdminRole } = await import('../src/models/AdminRole.js');
const { Listing, LISTING_STATUSES } = await import('../src/models/Listing.js');
const { Deal, DEAL_STATUSES } = await import('../src/models/Deal.js');
const { Order, ORDER_STATUSES, PAYMENT_STATUSES } = await import('../src/models/Order.js');
const { DeliveryRequest, DELIVERY_REQUEST_STATUSES } = await import('../src/models/DeliveryRequest.js');
const { Payment, PAYMENT_RECORD_STATUSES } = await import('../src/models/Payment.js');
const { DeliveryBoy, RIDER_VERIFICATION_STATUSES } = await import('../src/models/DeliveryBoy.js');
const { Delivery, DELIVERY_STATUSES } = await import('../src/models/Delivery.js');
const { resetSeedCache } = await import('../src/config/seedDefaults.js');

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27113;
let mongodProcess = null;
let tempDbPath = null;

function startLocalMongod(dbPath, port) {
  return new Promise((resolve, reject) => {
    const proc = spawn(SYSTEM_MONGOD, [
      '--dbpath',
      dbPath,
      '--port',
      String(port),
      '--bind_ip',
      '127.0.0.1',
      '--quiet',
    ]);
    const timer = setTimeout(() => reject(new Error('Timed out waiting for local mongod')), 15000);
    proc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('Waiting for connections')) {
        clearTimeout(timer);
        resolve(proc);
      }
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

before(async () => {
  let uri = process.env.TEST_MONGO_URI;
  if (!uri && fs.existsSync(SYSTEM_MONGOD)) {
    tempDbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'swayysl-checkout-test-'));
    mongodProcess = await startLocalMongod(tempDbPath, TEST_PORT);
    uri = `mongodb://127.0.0.1:${TEST_PORT}/swayysl_checkout_test`;
  } else if (!uri) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    const mem = await MongoMemoryServer.create();
    mongodProcess = { kill: () => mem.stop() };
    uri = mem.getUri();
  }
  await mongoose.connect(uri);
});

after(async () => {
  await mongoose.disconnect();
  if (mongodProcess) {
    if (typeof mongodProcess.once === 'function') {
      await new Promise((resolve) => {
        mongodProcess.once('exit', resolve);
        mongodProcess.kill('SIGTERM');
        setTimeout(resolve, 3000);
      });
    } else {
      await mongodProcess.kill();
    }
  }
  if (tempDbPath && fs.existsSync(tempDbPath)) {
    try {
      fs.rmSync(tempDbPath, { recursive: true, force: true });
    } catch {
      // Ignore Windows cleanup lock
    }
  }
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  resetSeedCache();
  env.razorpayKeyId = 'rzp_test_swayysl_key';
  env.razorpayKeySecret = 'rzp_test_swayysl_secret_987654321';
  env.razorpayWebhookSecret = 'rzp_webhook_secret_12345';
});

async function registerUser({ name, email, phone }) {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    phone,
    password: 'Password123',
    location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
  });
  assert.equal(res.status, 201);
  return { token: res.body.data.accessToken, user: res.body.data.user };
}

async function setupSellerAndListing(options = {}) {
  const email = options.email || 'seller.checkout@swayysl.in';
  const auth = await registerUser({
    name: options.name || 'Swayysl Checkout Seller',
    email,
    phone: options.phone || '+919826011122',
  });
  await User.updateOne(
    { _id: auth.user.id },
    {
      $addToSet: { roles: USER_ROLES.SELLER },
      $set: { activeRole: USER_ROLES.SELLER, sellerStatus: SELLER_STATUSES.APPROVED },
    }
  );
  await Seller.create({
    userId: auth.user.id,
    displayName: options.name || 'Swayysl Checkout Seller',
    businessName: 'Indore Verified Store',
    city: 'Indore',
    state: 'Madhya Pradesh',
    pincode: '452001',
    approvalStatus: SELLER_APPROVAL_STATUSES.APPROVED,
    isActive: true,
    verifiedBadge: true,
  });

  const relogin = await request(app).post('/api/auth/login').send({ email, password: 'Password123' });
  const sw = await request(app)
    .post('/api/users/switch-role')
    .set('Authorization', `Bearer ${relogin.body.data.accessToken}`)
    .send({ activeRole: USER_ROLES.SELLER });
  assert.equal(sw.status, 200);
  const sellerToken = sw.body.data.accessToken;

  const listing = await Listing.create({
    sellerId: auth.user.id,
    title: options.title || 'Apple iPhone 15 128GB',
    category: options.category || 'Electronics',
    description: 'Clean unit with box and bill.',
    condition: 'Like New',
    price: options.price || 52000,
    negotiable: true,
    checkoutEnabled: true,
    isOnlineCheckoutEnabled: true,
    shippingWeightKg: 0.5,
    dimensions: { lengthCm: 18, widthCm: 10, heightCm: 6 },
    supportedDeliveryMethods: [
      'SWAYYSL_DELIVERY',
      'SELLER_DELIVERY',
      'SELF_PICKUP',
      'MUTUAL_ARRANGEMENT',
    ],
    inventoryQuantity: options.inventoryQuantity ?? 1,
    location: {
      state: 'Madhya Pradesh',
      city: 'Indore',
      area: 'Vijay Nagar',
      pincode: '452010',
      lat: 22.7533,
      lng: 75.8937,
    },
    status: LISTING_STATUSES.ACTIVE,
  });

  return { sellerToken, sellerUser: auth.user, listing };
}

async function setupAdmin() {
  const superAdmin = await User.create({
    name: 'Root Super Admin',
    email: 'root.admin@swayysl.in',
    password: 'Password123',
    role: USER_ROLES.SUPER_ADMIN,
    roles: [USER_ROLES.SUPER_ADMIN],
    activeRole: USER_ROLES.SUPER_ADMIN,
  });
  const adminUser = await User.create({
    name: 'Payment & Delivery Admin',
    email: 'ops.admin@swayysl.in',
    password: 'Password123',
    role: USER_ROLES.ADMIN,
    roles: [USER_ROLES.ADMIN],
    activeRole: USER_ROLES.ADMIN,
  });
  await AdminRole.create({
    userId: adminUser._id,
    assignedBy: superAdmin._id,
    roleTitle: 'Marketplace Ops Lead',
    permissions: ['MANAGE_FINANCE', 'MANAGE_DELIVERIES', 'MANAGE_ORDERS_REFUNDS', 'VIEW_ANALYTICS'],
  });
  const loginRes = await request(app)
    .post('/api/auth/login')
    .send({ email: 'ops.admin@swayysl.in', password: 'Password123' });
  assert.equal(loginRes.status, 200);
  return { adminToken: loginRes.body.data.accessToken, adminUser };
}

function stubRazorpayFetch({ failOrderCreate = false } = {}) {
  const prevFetch = globalThis.fetch;
  let seq = 1;
  globalThis.fetch = async (url, init) => {
    const strUrl = String(url);
    if (strUrl.includes('api.razorpay.com/v1/orders')) {
      if (failOrderCreate) {
        return new Response(JSON.stringify({ error: { description: 'Gateway busy' } }), { status: 500 });
      }
      const orderId = `order_test_${seq++}_${crypto.randomBytes(2).toString('hex')}`;
      const bodyObj = init?.body ? JSON.parse(init.body) : {};
      return new Response(JSON.stringify({ id: orderId, amount: bodyObj.amount, currency: 'INR' }), {
        status: 200,
      });
    }
    return prevFetch(url, init);
  };
  return () => {
    globalThis.fetch = prevFetch;
  };
}

function signRazorpay(orderId, paymentId) {
  return crypto
    .createHmac('sha256', env.razorpayKeySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

describe('SWAYYSL Complete Buy -> 4 Delivery Methods -> Checkout -> Razorpay Test Payment -> Tracking Flow', () => {
  it('fixes 409 deal race cleanly, enforces seller confirmation & blocks unauthorized/competing buyers', async () => {
    const { sellerToken, listing } = await setupSellerAndListing();
    const buyer1 = await registerUser({
      name: 'Buyer One',
      email: 'b1.race@swayysl.in',
      phone: '+919826022211',
    });
    const buyer2 = await registerUser({
      name: 'Buyer Two',
      email: 'b2.race@swayysl.in',
      phone: '+919826022222',
    });

    const enqRes = await request(app)
      .post(`/api/listings/${listing._id}/enquire`)
      .set('Authorization', `Bearer ${buyer1.token}`)
      .send({ text: 'Ready to buy at 48000' });
    assert.equal(enqRes.status, 201);
    const convId = enqRes.body.data.conversation._id;

    // Buyer creates deal -> initially PENDING_CONFIRMATION (seller has not confirmed yet)
    const createDealRes = await request(app)
      .post('/api/deals')
      .set('Authorization', `Bearer ${buyer1.token}`)
      .send({ listingId: listing._id, conversationId: convId, finalAgreedPrice: 48000 });
    assert.equal(createDealRes.status, 201);
    const dealId = createDealRes.body.data.deal._id;

    // Buyer cannot process-to-buy before seller confirms
    const unconfirmedProc = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer1.token}`)
      .send({ dealId });
    assert.equal(unconfirmedProc.status, 400);

    // Seller confirms the deal
    const sellerConfirmRes = await request(app)
      .patch(`/api/deals/${dealId}/seller-confirm`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({});
    assert.equal(sellerConfirmRes.status, 200);
    assert.equal(sellerConfirmRes.body.data.deal.status, DEAL_STATUSES.SELLER_CONFIRMED);

    // Unauthorized second buyer cannot start checkout on Buyer 1's deal
    const hijackRes = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer2.token}`)
      .send({ dealId });
    assert.equal(hijackRes.status, 403);

    // Concurrent clicks by Buyer 1 on process-to-buy/from-deal never fail with spurious 409!
    const concurrentCalls = await Promise.all([
      request(app).post(`/api/orders/from-deal/${dealId}`).set('Authorization', `Bearer ${buyer1.token}`).send({}),
      request(app).post('/api/orders/process-to-buy').set('Authorization', `Bearer ${buyer1.token}`).send({ dealId }),
      request(app).post(`/api/orders/from-deal/${dealId}`).set('Authorization', `Bearer ${buyer1.token}`).send({}),
    ]);
    for (const r of concurrentCalls) {
      assert.ok([200, 201].includes(r.status), `Expected 200/201, got ${r.status}: ${r.body?.message}`);
    }
    const orderIds = new Set(concurrentCalls.map((r) => r.body.data.order._id));
    assert.equal(orderIds.size, 1);

    // Buyer 2 trying to Buy Now on the same single-unit listing simultaneously is blocked 409!
    const competingBuy = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer2.token}`)
      .send({ listingId: listing._id });
    assert.equal(competingBuy.status, 409);

    // Cancelled / expired deal cannot checkout cleanly (400/409)
    const expiredDeal = await Deal.create({
      dealNumber: 'DL-TEST-EXPIRED-001',
      listingId: listing._id,
      buyerId: buyer2.user.id,
      sellerId: listing.sellerId,
      finalAgreedPrice: 45000,
      status: DEAL_STATUSES.EXPIRED,
      sellerConfirmedAt: new Date(),
    });
    const expRes = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer2.token}`)
      .send({ dealId: expiredDeal._id });
    assert.equal(expRes.status, 400);
  });

  it('supports SELLER_DELIVERY fee update + buyer charge approval gating, rejection & Seller-specific tracking (no rider)', async () => {
    const { sellerToken, listing } = await setupSellerAndListing({ title: 'Sony PS5 Console', price: 38000 });
    const otherSeller = await setupSellerAndListing({
      email: 'other.seller@swayysl.in',
      phone: '+919826099988',
      name: 'Other Seller',
    });
    const buyer = await registerUser({
      name: 'Seller Delivery Buyer',
      email: 'buyer.sellerdel@swayysl.in',
      phone: '+919826033311',
    });

    // Step 1: Process to Buy
    const ptb = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: listing._id });
    assert.equal(ptb.status, 201);
    const orderId = ptb.body.data.order._id;

    // Step 2/3: Buyer creates SELLER_DELIVERY request with mandatory vehicle selection
    const reqCreate = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleCategory: 'BIKE',
        deliveryAddress: {
          fullName: 'Seller Delivery Buyer',
          phone: '9826033311',
          addressLine: '14 Palasia Square',
          city: 'Indore',
          state: 'Madhya Pradesh',
          pincode: '452001',
        },
      });
    assert.equal(reqCreate.status, 201);
    assert.equal(reqCreate.body.data.deliveryRequest.vehicleCategory, 'BIKE');
    assert.equal(reqCreate.body.data.deliveryRequest.vehicleType, 'BIKE');
    const drId = reqCreate.body.data.deliveryRequest._id;
    assert.equal(reqCreate.body.data.deliveryRequest.deliveryStatus, DELIVERY_REQUEST_STATUSES.PENDING_SELLER_CONFIRMATION);
    assert.equal(reqCreate.body.data.deliveryRequest.assignedDeliveryPartnerId, null);

    // Step 4 Gate: Buyer cannot checkout before Seller confirms delivery request
    const blockedCo = await request(app)
      .post('/api/orders/checkout')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ orderId });
    assert.equal(blockedCo.status, 409);

    // Another seller cannot accept or view this delivery request (IDOR 403 check)
    const idorAccept = await request(app)
      .patch(`/api/delivery-requests/${drId}/accept`)
      .set('Authorization', `Bearer ${otherSeller.sellerToken}`)
      .send({ deliveryCharge: 200 });
    assert.equal(idorAccept.status, 403);

    // Seller proposes ₹250 delivery charge -> requires buyer approval!
    const sellerAccept = await request(app)
      .patch(`/api/delivery-requests/${drId}/accept`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ deliveryCharge: 250, estimatedDays: 2 });
    assert.equal(sellerAccept.status, 200);
    assert.equal(sellerAccept.body.data.deliveryRequest.deliveryStatus, DELIVERY_REQUEST_STATUSES.REQUESTED);
    assert.equal(sellerAccept.body.data.deliveryRequest.chargeApprovalStatus, 'PENDING_BUYER_APPROVAL');
    assert.equal(sellerAccept.body.data.deliveryRequest.assignedDeliveryPartnerId, null);

    // Checkout STILL blocked until buyer explicitly approves changed fee
    const blockedUnapproved = await request(app)
      .post('/api/orders/checkout')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ orderId });
    assert.equal(blockedUnapproved.status, 409);

    // Buyer approves updated charge
    const buyerConfirm = await request(app)
      .patch(`/api/delivery-requests/${drId}/confirm`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ approveCharges: true });
    assert.equal(buyerConfirm.status, 200);
    assert.equal(buyerConfirm.body.data.deliveryRequest.deliveryStatus, DELIVERY_REQUEST_STATUSES.ACCEPTED);

    // Final Checkout computes ₹38000 + ₹250 = ₹38250 on backend!
    const checkoutRes = await request(app)
      .post('/api/orders/checkout')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ orderId, confirmUpdatedCharges: true });
    assert.equal(checkoutRes.status, 200);
    assert.equal(checkoutRes.body.data.summary.totalPayable, 38250);
    assert.equal(checkoutRes.body.data.order.status, ORDER_STATUSES.PENDING_PAYMENT);

    // Restore Razorpay stub & complete payment
    const restoreFetch = stubRazorpayFetch();
    try {
      const payCreate = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({ orderId });
      assert.equal(payCreate.status, 201);
      assert.equal(payCreate.body.data.amount, 38250);

      const rzpPayId = 'pay_seller_del_001';
      const sig = signRazorpay(payCreate.body.data.razorpayOrderId, rzpPayId);
      const verifyRes = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          orderId,
          paymentId: payCreate.body.data.paymentId,
          razorpayOrderId: payCreate.body.data.razorpayOrderId,
          razorpayPaymentId: rzpPayId,
          razorpaySignature: sig,
        });
      assert.equal(verifyRes.status, 200);
      assert.equal(verifyRes.body.data.order.status, ORDER_STATUSES.CONFIRMED);
      assert.equal(verifyRes.body.data.order.paymentStatus, PAYMENT_STATUSES.PAID);
      // Verify NO rider or SWAYYSL delivery was created for Seller Delivery
      assert.equal(verifyRes.body.data.order.deliveryId, null);

      // Method-specific tracking timeline reflects Seller Delivery steps
      const trackRes = await request(app)
        .get(`/api/orders/${orderId}/tracking`)
        .set('Authorization', `Bearer ${buyer.token}`);
      assert.equal(trackRes.status, 200);
      assert.deepEqual(
        trackRes.body.data.timeline.map((s) => s.label),
        ['Seller Accepted', 'Preparing Package', 'Dispatched', 'In Transit', 'Delivered']
      );

      // Other seller cannot access this seller's order (403 IDOR)
      const forbiddenSellerGet = await request(app)
        .get(`/api/orders/${orderId}`)
        .set('Authorization', `Bearer ${otherSeller.sellerToken}`);
      assert.equal(forbiddenSellerGet.status, 403);
    } finally {
      restoreFetch();
    }

    // Also verify seller rejecting a separate delivery request works cleanly
    const order2Seller = await setupSellerAndListing({
      email: 'reject.seller@swayysl.in',
      phone: '+919826044411',
      title: 'Office Chair',
      price: 5500,
    });
    const ptb2 = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: order2Seller.listing._id });
    const dr2 = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId: ptb2.body.data.order._id,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'BIKE',
        deliveryAddress: { addressLine: '99 Street', city: 'Indore', postalCode: '452001' },
      });
    assert.equal(dr2.status, 201);
    const rejRes = await request(app)
      .patch(`/api/delivery-requests/${dr2.body.data.deliveryRequest._id}/reject`)
      .set('Authorization', `Bearer ${order2Seller.sellerToken}`)
      .send({ reason: 'Outside my self-delivery radius' });
    assert.equal(rejRes.status, 200);
    assert.equal(rejRes.body.data.deliveryRequest.deliveryStatus, DELIVERY_REQUEST_STATUSES.REJECTED);
  });

  it('completes SELF_PICKUP & MUTUAL_ARRANGEMENT end-to-end with counter-proposals, OTP handover verification & order completion', async () => {
    const { sellerToken, listing } = await setupSellerAndListing({ title: 'MacBook Air M2', price: 72000 });
    const buyer = await registerUser({
      name: 'Pickup Buyer',
      email: 'buyer.pickup@swayysl.in',
      phone: '+919826055511',
    });

    const ptb = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: listing._id });
    const orderId = ptb.body.data.order._id;

    // Mutual arrangement -> Seller counter-proposes -> Buyer confirms counter-proposal!
    const drMutual = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId,
        deliveryMethod: 'MUTUAL_ARRANGEMENT',
        mutualArrangement: {
          meetingLocation: 'TI Mall Entrance',
          proposedDate: '2026-12-20',
          proposedTime: '05:00 PM',
        },
      });
    assert.equal(drMutual.status, 201);
    const drId = drMutual.body.data.deliveryRequest._id;

    const counterRes = await request(app)
      .patch(`/api/delivery-requests/${drId}/accept`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        meetingLocation: 'Phoenix Citadel Food Court',
        proposedDate: '2026-12-20',
        proposedTime: '06:30 PM',
      });
    assert.equal(counterRes.status, 200);
    assert.equal(counterRes.body.data.deliveryRequest.deliveryStatus, DELIVERY_REQUEST_STATUSES.REQUESTED);

    const confirmCounter = await request(app)
      .patch(`/api/delivery-requests/${drId}/confirm`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({});
    assert.equal(confirmCounter.status, 200);
    assert.equal(confirmCounter.body.data.deliveryRequest.deliveryStatus, DELIVERY_REQUEST_STATUSES.ACCEPTED);
    const buyerOtp = confirmCounter.body.data.deliveryRequest.pickupOtp;
    assert.match(buyerOtp, /^[0-9]{6}$/);

    const restoreFetch = stubRazorpayFetch();
    try {
      const co = await request(app)
        .post('/api/orders/checkout')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({ orderId });
      assert.equal(co.status, 200);
      assert.equal(co.body.data.summary.totalPayable, 72000);

      const payInit = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({ orderId });
      assert.equal(payInit.status, 201);

      const sig = signRazorpay(payInit.body.data.razorpayOrderId, 'pay_mutual_001');
      const vRes = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          orderId,
          razorpayOrderId: payInit.body.data.razorpayOrderId,
          razorpayPaymentId: 'pay_mutual_001',
          razorpaySignature: sig,
        });
      assert.equal(vRes.status, 200);
      assert.equal(vRes.body.data.order.status, ORDER_STATUSES.CONFIRMED);

      // Seller verifies 6-digit Handover OTP -> marks DELIVERED & listing SOLD!
      const badOtp = await request(app)
        .patch(`/api/delivery-requests/${drId}/verify-otp`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({ otp: '000000' });
      assert.equal(badOtp.status, 400);

      const goodOtp = await request(app)
        .patch(`/api/delivery-requests/${drId}/verify-otp`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({ otp: buyerOtp });
      assert.equal(goodOtp.status, 200);
      assert.equal(goodOtp.body.data.order.status, ORDER_STATUSES.DELIVERED);

      const updatedListing = await Listing.findById(listing._id);
      assert.equal(updatedListing.status, LISTING_STATUSES.SOLD);

      const trackRes = await request(app)
        .get(`/api/orders/${orderId}/tracking`)
        .set('Authorization', `Bearer ${buyer.token}`);
      assert.equal(trackRes.status, 200);
      assert.deepEqual(
        trackRes.body.data.timeline.map((s) => s.label),
        ['Arrangement Confirmed', 'Meeting Scheduled', 'Handover Initiated', 'OTP Verified', 'Completed']
      );
    } finally {
      restoreFetch();
    }
  });

  it('handles Razorpay failures, safe non-duplicate retry, invalid signatures, replay/IDOR blocking, webhooks & Admin stats', async () => {
    const { adminToken } = await setupAdmin();
    const { sellerUser, listing } = await setupSellerAndListing({ title: 'Canon DSLR Kit', price: 29000 });
    const buyer = await registerUser({
      name: 'Retry Buyer',
      email: 'buyer.retry@swayysl.in',
      phone: '+919826066611',
    });
    const hackerBuyer = await registerUser({
      name: 'Unauthorized Buyer',
      email: 'hacker@swayysl.in',
      phone: '+919826066699',
    });

    // Ensure an online two-wheeler rider exists so SWAYYSL_DELIVERY auto-dispatches on payment success
    const riderUser = await registerUser({
      name: 'Rapid Rider',
      email: 'rider.rapid@swayysl.in',
      phone: '+919826077711',
    });
    await User.updateOne({ _id: riderUser.user.id }, { $addToSet: { roles: USER_ROLES.RIDER } });
    await DeliveryBoy.create({
      userId: riderUser.user.id,
      fullName: 'Rapid Rider',
      phone: '9826077711',
      email: 'rider.rapid@swayysl.in',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      serviceZones: ['Indore'],
      vehicleType: 'TWO_WHEELER',
      vehicleModel: 'Honda Activa',
      registrationNumber: 'MP09AB1234',
      maxWeightKg: 25,
      isOnline: true,
      isAvailable: true,
      verificationStatus: RIDER_VERIFICATION_STATUSES.APPROVED,
      currentLocation: { lat: 22.749, lng: 75.89, updatedAt: new Date() },
    });

    const ptb = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: listing._id });
    const orderId = ptb.body.data.order._id;

    // Create EXPRESS SWAYYSL_DELIVERY request -> server computes delivery fee + GST on backend
    const drSwayysl = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId,
        deliveryMethod: 'SWAYYSL_DELIVERY',
        deliverySpeed: 'EXPRESS',
        vehicleCategory: 'TWO_WHEELER',
        deliveryAddress: {
          fullName: 'Retry Buyer',
          phone: '9826066611',
          addressLine: '55 AB Road',
          city: 'Indore',
          state: 'Madhya Pradesh',
          pincode: '452001',
        },
        deliveryCoordinates: { lat: 22.7256, lng: 75.8657 },
      });
    assert.equal(drSwayysl.status, 201);

    // 1. Razorpay order creation gateway outage -> 502 cleanly
    const restoreFailFetch = stubRazorpayFetch({ failOrderCreate: true });
    const failedCreate = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ orderId });
    assert.equal(failedCreate.status, 502);
    restoreFailFetch();

    // 2. Razorpay works -> Attempt #1 created -> Buyer aborts/fails -> Order preserved -> Retry creates Attempt #2
    const restoreFetch = stubRazorpayFetch();
    try {
      const attempt1 = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({ orderId });
      assert.equal(attempt1.status, 201);
      assert.equal(attempt1.body.data.attemptNumber, 1);

      const failRec = await request(app)
        .post('/api/payments/fail')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          orderId,
          paymentId: attempt1.body.data.paymentId,
          reason: 'Card declined by issuer',
        });
      assert.equal(failRec.status, 200);
      assert.equal(failRec.body.data.retryAllowed, true);

      // Safe retry on SAME order creates Attempt #2, zero duplicate orders!
      const attempt2 = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({ orderId });
      assert.equal(attempt2.status, 201);
      assert.equal(attempt2.body.data.attemptNumber, 2);
      assert.equal(await Order.countDocuments({ listingId: listing._id, buyerId: buyer.user.id }), 1);

      // Invalid signature rejected 400 + Unauthorized buyer rejected 403!
      const otherVerify = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', `Bearer ${hackerBuyer.token}`)
        .send({
          orderId,
          razorpayOrderId: attempt2.body.data.razorpayOrderId,
          razorpayPaymentId: 'pay_hack_1',
          razorpaySignature: 'deadbeef',
        });
      assert.equal(otherVerify.status, 403);

      const badSig = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          orderId,
          razorpayOrderId: attempt2.body.data.razorpayOrderId,
          razorpayPaymentId: 'pay_bad_sig',
          razorpaySignature: '0000000000000000000000000000000000000000000000000000000000000000',
        });
      assert.equal(badSig.status, 400);

      // Retry Attempt #3 succeeds & confirms via webhook AND duplicate webhook is idempotent!
      const attempt3 = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({ orderId });
      assert.equal(attempt3.status, 201);
      assert.equal(attempt3.body.data.attemptNumber, 3);

      const webhookBody = JSON.stringify({
        id: 'evt_swayysl_capture_001',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_webhook_retry_3',
              order_id: attempt3.body.data.razorpayOrderId,
              amount: attempt3.body.data.amountPaise,
              status: 'captured',
            },
          },
        },
      });
      const whSig = crypto
        .createHmac('sha256', env.razorpayWebhookSecret)
        .update(webhookBody)
        .digest('hex');

      const wh1 = await request(app)
        .post('/api/payments/webhook')
        .set('x-razorpay-signature', whSig)
        .set('Content-Type', 'application/json')
        .send(webhookBody);
      assert.equal(wh1.status, 200);
      assert.equal(wh1.body.data.processed, true);

      // Duplicate webhook replay stays idempotent
      const wh2 = await request(app)
        .post('/api/payments/webhook')
        .set('x-razorpay-signature', whSig)
        .set('Content-Type', 'application/json')
        .send(webhookBody);
      assert.equal(wh2.status, 200);
      assert.equal(wh2.body.data.idempotent, true);
      assert.equal(wh2.body.data.replayed, true);

      // Delayed failure CANNOT overwrite SUCCESS!
      const lateFail = await request(app)
        .post('/api/payments/fail')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({ orderId, paymentId: attempt3.body.data.paymentId });
      assert.equal(lateFail.status, 200);
      assert.equal(lateFail.body.data.preservedSuccess, true);

      // Verify SWAYYSL_DELIVERY request created without auto-dispatch (Seller assigns Delivery Boy manually)
      const linkedOrder = await Order.findById(orderId);
      assert.equal(linkedOrder.status, ORDER_STATUSES.CONFIRMED);
      assert.equal(linkedOrder.paymentStatus, PAYMENT_STATUSES.PAID);
      assert.ok(linkedOrder.deliveryId);
      const deliv = await Delivery.findById(linkedOrder.deliveryId);
      assert.equal(deliv.status, DELIVERY_STATUSES.DELIVERY_REQUESTED);
      assert.equal(deliv.riderId, null);

      // Duplicate verify returns idempotent 200
      const dupVerify = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          orderId,
          paymentId: attempt3.body.data.paymentId,
          razorpayOrderId: attempt3.body.data.razorpayOrderId,
          razorpayPaymentId: 'pay_webhook_retry_3',
          razorpaySignature: signRazorpay(attempt3.body.data.razorpayOrderId, 'pay_webhook_retry_3'),
        });
      assert.equal(dupVerify.status, 200);
      assert.equal(dupVerify.body.data.alreadyVerified, true);

      // Admin Payment Monitoring & Delivery Requests reflect exact DB numbers!
      const adminFin = await request(app)
        .get('/api/admin/finance')
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(adminFin.status, 200);
      assert.equal(adminFin.body.data.paymentSummary.totalSuccessfulPayments, 1);
      assert.equal(adminFin.body.data.paymentSummary.failedPayments, 2);
      assert.equal(adminFin.body.data.paymentSummary.totalTransactionAmount, attempt3.body.data.amount);

      const adminDr = await request(app)
        .get('/api/admin/delivery-requests')
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(adminDr.status, 200);
      assert.equal(adminDr.body.data.deliveryRequests.length, 1);

      // Verify buyer payment lookup works & unauthorized buyer gets 403
      const payGetOk = await request(app)
        .get(`/api/payments/${attempt3.body.data.paymentId}`)
        .set('Authorization', `Bearer ${buyer.token}`);
      assert.equal(payGetOk.status, 200);
      assert.equal(payGetOk.body.data.payment.status, PAYMENT_RECORD_STATUSES.SUCCESS);

      const payGetForbidden = await request(app)
        .get(`/api/payments/${attempt3.body.data.paymentId}`)
        .set('Authorization', `Bearer ${hackerBuyer.token}`);
      assert.equal(payGetForbidden.status, 403);
      assert.equal(await Payment.countDocuments({ sellerId: sellerUser.id, status: PAYMENT_RECORD_STATUSES.SUCCESS }), 1);
    } finally {
      restoreFetch();
    }
  });

  it('enforces mandatory delivery vehicle selection across POST /api/delivery-requests, ownership, duplicates, and Seller panel display', async () => {
    const { Notification } = await import('../src/models/Notification.js');
    const { Vehicle } = await import('../src/models/Vehicle.js');
    const { sellerToken, sellerUser, listing } = await setupSellerAndListing({
      email: 'vehicle.req.seller@swayysl.in',
      phone: '+919826077711',
      title: 'Sony WH-1000XM5 Headphones',
      price: 18500,
    });
    const buyer = await registerUser({
      name: 'Vehicle Gate Buyer',
      email: 'vehicle.req.buyer@swayysl.in',
      phone: '+919826077722',
    });
    const otherBuyer = await registerUser({
      name: 'Other Unauthorized Buyer',
      email: 'other.req.buyer@swayysl.in',
      phone: '+919826077733',
    });

    const ptb = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: listing._id });
    assert.equal(ptb.status, 201);
    const orderId = ptb.body.data.order._id;

    // 1. Missing vehicle -> HTTP 400, zero DB writes, zero Seller notification
    const missingRes = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId,
        deliveryMethod: 'SELLER_DELIVERY',
        deliveryAddress: '14 Palasia Square, Indore 452001',
      });
    assert.equal(missingRes.status, 400);
    assert.equal(
      missingRes.body.message,
      'Please select a delivery vehicle before submitting your delivery request.'
    );
    assert.equal(await DeliveryRequest.countDocuments({ orderId }), 0);
    assert.equal(await Notification.countDocuments({ userId: sellerUser.id, category: 'DELIVERY' }), 0);

    // 4 & 5. Empty, whitespace, null, and invalid vehicle types (e.g. HELICOPTER, empty '') -> HTTP 400
    for (const badPayload of [
      { vehicleCategory: '' },
      { vehicleType: '   ' },
      { vehicleCategory: null },
      { vehicleType: 'HELICOPTER' },
    ]) {
      const badRes = await request(app)
        .post('/api/delivery-requests')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          orderId,
          deliveryMethod: 'SELLER_DELIVERY',
          deliveryAddress: { addressLine: '14 Palasia Square', city: 'Indore', postalCode: '452001' },
          ...badPayload,
        });
      assert.equal(badRes.status, 400);
    }
    assert.equal(await DeliveryRequest.countDocuments({ orderId }), 0);
    assert.equal(await Notification.countDocuments({ userId: sellerUser.id, category: 'DELIVERY' }), 0);

    // 3. Selecting 'CAR' when CAR is a supported active vehicle in Vehicle catalog -> HTTP 201 on an eligible order
    const { listing: carListing } = await setupSellerAndListing({
      email: 'vehicle.car.seller@swayysl.in',
      phone: '+919826077799',
      title: 'Sony PlayStation 5 Console',
      price: 44000,
    });
    const carPtb = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: carListing._id });
    assert.equal(carPtb.status, 201);
    const carRes = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId: carPtb.body.data.order._id,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'CAR',
        deliveryAddress: '14 Palasia Square, Indore 452001',
      });
    assert.equal(carRes.status, 201);
    assert.equal(carRes.body.data.deliveryRequest.vehicleType, 'CAR');
    const activeCarVehicle = await Vehicle.findOne({ type: 'CAR', isActive: true });
    assert.ok(activeCarVehicle, 'CAR vehicle category should be active in Vehicle catalog');

    // 6. Unauthorized buyer submitting another customer's order -> HTTP 403
    const otherBuyerRes = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${otherBuyer.token}`)
      .send({
        orderId,
        vehicleType: 'BIKE',
        deliveryAddress: '99 Hijack Rd, Indore 452001',
      });
    assert.equal(otherBuyerRes.status, 403);
    assert.equal(await DeliveryRequest.countDocuments({ orderId }), 0);

    // Seller panel sees zero pending delivery requests before valid submission
    const sellerBefore = await request(app)
      .get('/api/delivery-requests/seller')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(sellerBefore.status, 200);
    assert.equal(sellerBefore.body.data.deliveryRequests.length, 0);

    // 2. Customer selects BIKE (with string deliveryAddress as in API example) -> HTTP 201 & saved properly
    const validRes = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId,
        vehicleType: 'BIKE',
        deliveryAddress: '14 Palasia Square, Indore 452001',
      });
    assert.equal(validRes.status, 201);
    const createdReq = validRes.body.data.deliveryRequest;
    assert.equal(createdReq.vehicleCategory, 'BIKE');
    assert.equal(createdReq.preferredVehicle, 'BIKE');
    assert.equal(createdReq.vehicleType, 'BIKE');
    assert.equal(createdReq.vehicleDetails?.name, 'Bike');
    assert.equal(createdReq.deliveryStatus, DELIVERY_REQUEST_STATUSES.PENDING_SELLER_CONFIRMATION);

    // 7. Duplicate active submission for the same order, method, and vehicle -> HTTP 409
    const dupRes = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'BIKE',
        deliveryAddress: '14 Palasia Square, Indore 452001',
      });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.body.data?.existingDeliveryRequest?._id, createdReq._id);
    assert.equal(await DeliveryRequest.countDocuments({ orderId }), 1);

    // 8 & 9. Seller receives valid request with BIKE + details preserved across Seller dashboard refreshes
    const [sellerFetch1, sellerFetch2] = await Promise.all([
      request(app).get('/api/delivery-requests/seller').set('Authorization', `Bearer ${sellerToken}`),
      request(app).get('/api/delivery-requests/seller').set('Authorization', `Bearer ${sellerToken}`),
    ]);
    assert.equal(sellerFetch1.status, 200);
    assert.equal(sellerFetch1.body.data.deliveryRequests.length, 1);
    assert.equal(sellerFetch1.body.data.deliveryRequests[0].vehicleCategory, 'BIKE');
    assert.equal(sellerFetch1.body.data.deliveryRequests[0].vehicleType, 'BIKE');
    assert.equal(sellerFetch1.body.data.deliveryRequests[0].vehicleDetails?.name, 'Bike');

    assert.equal(sellerFetch2.status, 200);
    assert.equal(sellerFetch2.body.data.deliveryRequests.length, 1);
    assert.equal(sellerFetch2.body.data.deliveryRequests[0].vehicleType, 'BIKE');
    assert.equal(sellerFetch2.body.data.deliveryRequests[0].vehicleDetails?.name, 'Bike');
    assert.ok((await Notification.countDocuments({ userId: sellerUser.id, category: 'DELIVERY' })) >= 1);
  });

  it('prevents concurrent race 409/duplicates on POST /api/delivery-requests while allowing idempotent retries, pre-confirm switches, and post-reject resubmissions', async () => {
    const { sellerToken, listing } = await setupSellerAndListing({
      email: 'race.req.seller@swayysl.in',
      phone: '+919826088811',
      title: 'Nintendo Switch OLED',
      price: 26500,
    });
    const buyer = await registerUser({
      name: 'Race Guard Buyer',
      email: 'race.req.buyer@swayysl.in',
      phone: '+919826088822',
    });
    const stranger = await registerUser({
      name: 'Stranger Buyer',
      email: 'race.req.stranger@swayysl.in',
      phone: '+919826088833',
    });

    // Order A: test simultaneous concurrent requests
    const ptbA = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: listing._id });
    assert.equal(ptbA.status, 201);
    const orderA = ptbA.body.data.order._id;

    // Wrong buyer blocked with 403
    const forbidden = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${stranger.token}`)
      .send({
        orderId: orderA,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'BIKE',
        deliveryAddress: '10 MG Road, Indore 452001',
      });
    assert.equal(forbidden.status, 403);

    // Two simultaneous requests on Order A -> atomic mutex allows 1 (201) and rejects 1 cleanly (409)
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/delivery-requests')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          orderId: orderA,
          deliveryMethod: 'SELLER_DELIVERY',
          vehicleType: 'BIKE',
          deliveryAddress: '10 MG Road, Indore 452001',
        }),
      request(app)
        .post('/api/delivery-requests')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          orderId: orderA,
          deliveryMethod: 'SELLER_DELIVERY',
          vehicleType: 'BIKE',
          deliveryAddress: '10 MG Road, Indore 452001',
        }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);
    assert.equal(await DeliveryRequest.countDocuments({ orderId: orderA }), 1);
    const unlockedOrder = await Order.findById(orderA);
    assert.equal(unlockedOrder.deliveryRequestInFlight, false);

    // Deliberate switch from BIKE -> SCOOTER while still PENDING_SELLER_CONFIRMATION replaces cleanly
    const switchRes = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId: orderA,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'SCOOTER',
        deliveryAddress: '10 MG Road, Indore 452001',
      });
    assert.equal(switchRes.status, 201);
    const scooterReqId = switchRes.body.data.deliveryRequest._id;

    // Duplicate check after switch + idempotencyKey behavior
    const dupScooter = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId: orderA,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'SCOOTER',
        deliveryAddress: '10 MG Road, Indore 452001',
      });
    assert.equal(dupScooter.status, 409);
    assert.equal(dupScooter.body.data?.existingDeliveryRequest?._id, scooterReqId);

    // Order B: test idempotencyKey retry, rejection resubmission, active lock, and delivered order block
    const { listing: listingB } = await setupSellerAndListing({
      email: 'race.req.seller2@swayysl.in',
      phone: '+919826088844',
      title: 'Sony Alpha Camera Body',
      price: 68000,
    });
    const ptbB = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: listingB._id });
    assert.equal(ptbB.status, 201);
    const orderB = ptbB.body.data.order._id;

    const idemPayload = {
      orderId: orderB,
      deliveryMethod: 'SELLER_DELIVERY',
      vehicleType: 'BIKE',
      idempotencyKey: `idem-${orderB}-bike`,
      deliveryAddress: '22 Scheme 54, Indore 452010',
    };
    const firstIdem = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send(idemPayload);
    const retryIdem = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send(idemPayload);
    assert.equal(firstIdem.status, 201);
    assert.equal(retryIdem.status, 201);
    assert.equal(retryIdem.body.data.deliveryRequest._id, firstIdem.body.data.deliveryRequest._id);

    // Seller rejects request -> Buyer can immediately submit a fresh valid request with CAR
    const rejRes = await request(app)
      .patch(`/api/delivery-requests/${firstIdem.body.data.deliveryRequest._id}/reject`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ reason: 'Bike not safe for high value camera; choose Car' });
    // Note: seller2 owns listingB — login/use seller2 or expect 403 from seller1
    assert.equal(rejRes.status, 403);

    await DeliveryRequest.updateOne(
      { _id: firstIdem.body.data.deliveryRequest._id },
      { $set: { deliveryStatus: DELIVERY_REQUEST_STATUSES.SELLER_REJECTED, rejectionReason: 'Use Car' } }
    );
    const afterReject = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId: orderB,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'CAR',
        deliveryAddress: '22 Scheme 54, Indore 452010',
      });
    assert.equal(afterReject.status, 201);

    // Once active request moves into DELIVERY_BOY_ASSIGNED / OUT_FOR_DELIVERY, switching/duplicating is blocked with 409
    await DeliveryRequest.updateOne(
      { _id: afterReject.body.data.deliveryRequest._id },
      { $set: { deliveryStatus: DELIVERY_REQUEST_STATUSES.DELIVERY_BOY_ASSIGNED } }
    );
    const blockedSwitch = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId: orderB,
        deliveryMethod: 'SELF_PICKUP',
        pickupSchedule: { preferredDate: '2026-12-20', timeSlot: '11:00 AM - 1:00 PM' },
      });
    assert.equal(blockedSwitch.status, 409);

    // Delivered orders block new delivery requests cleanly with HTTP 400
    await Order.updateOne({ _id: orderB }, { $set: { status: ORDER_STATUSES.DELIVERED } });
    const deliveredAttempt = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId: orderB,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'CAR',
        deliveryAddress: '22 Scheme 54, Indore 452010',
      });
    assert.equal(deliveredAttempt.status, 400);
  });

  it('surfaces legacy ACCEPTED SELLER_DELIVERY requests without vehicle in Seller Panel and allows buyer to attach a vehicle once without 409', async () => {
    const { sellerToken, sellerUser, listing } = await setupSellerAndListing({
      email: 'mj.legacy@swayysl.in',
      phone: '+919826099911',
      title: 'Apsica Smart Gadget',
      price: 5500,
    });
    const buyer = await registerUser({
      name: 'prince1 Legacy Buyer',
      email: 'prince1.legacy@swayysl.in',
      phone: '+919826099922',
    });

    const ptbRes = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: listing._id });
    assert.equal(ptbRes.status, 201);
    const order = ptbRes.body.data.order;

    const legacyReq = await DeliveryRequest.create({
      orderReference: order.orderNumber,
      orderId: order._id,
      listingId: listing._id,
      buyerId: buyer.user.id,
      sellerId: sellerUser.id,
      deliveryMethod: 'SELLER_DELIVERY',
      deliveryStatus: DELIVERY_REQUEST_STATUSES.ACCEPTED,
      vehicleCategory: null,
      preferredVehicle: null,
      approvedVehicle: null,
      pickupAddress: { addressLine: 'Vijay Nagar, Indore', city: 'Indore' },
      deliveryAddress: { addressLine: 'Bhawarkua, Indore', city: 'Indore' },
      buyerConfirmation: { confirmed: true, confirmedBy: buyer.user.id, confirmedAt: new Date() },
      sellerConfirmation: { confirmed: true, confirmedBy: sellerUser.id, confirmedAt: new Date() },
    });
    await Order.updateOne(
      { _id: order._id },
      { $set: { deliveryMethod: 'SELLER_DELIVERY', deliveryRequestId: legacyReq._id } }
    );

    const sellerBeforeRes = await request(app)
      .get('/api/delivery-requests/seller')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(sellerBeforeRes.status, 200);
    assert.equal(sellerBeforeRes.body.data.deliveryRequests.length, 1);
    assert.equal(sellerBeforeRes.body.data.deliveryRequests[0]._id, legacyReq._id.toString());
    assert.equal(sellerBeforeRes.body.data.deliveryRequests[0].vehicleCategory, null);

    const attachVehicleRes = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId: order._id,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'BIKE',
        deliveryAddress: 'Bhawarkua Main Road, Indore 452001',
      });
    assert.equal(attachVehicleRes.status, 201);
    assert.equal(attachVehicleRes.body.data.deliveryRequest._id, legacyReq._id.toString());
    assert.equal(attachVehicleRes.body.data.deliveryRequest.vehicleCategory, 'BIKE');
    assert.equal(attachVehicleRes.body.data.deliveryRequest.preferredVehicle, 'BIKE');
    assert.equal(attachVehicleRes.body.data.deliveryRequest.approvedVehicle, 'BIKE');
    assert.equal(await DeliveryRequest.countDocuments({ orderId: order._id }), 1);

    const duplicateAfterAttach = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId: order._id,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'BIKE',
        deliveryAddress: 'Bhawarkua Main Road, Indore 452001',
      });
    assert.equal(duplicateAfterAttach.status, 409);

    const sellerAfterRes = await request(app)
      .get('/api/delivery-requests/seller')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(sellerAfterRes.status, 200);
    assert.equal(sellerAfterRes.body.data.deliveryRequests.length, 1);
    assert.equal(sellerAfterRes.body.data.deliveryRequests[0].vehicleCategory, 'BIKE');
  });
});
