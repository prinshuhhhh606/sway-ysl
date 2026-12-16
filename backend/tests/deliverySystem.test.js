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
process.env.JWT_SECRET = 'test_jwt_secret_key_for_delivery_system_suite';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_for_delivery_system_suite';
process.env.RAZORPAY_VERIFY_FETCH = 'false';

const { default: app } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');
const { User, USER_ROLES, SELLER_STATUSES } = await import('../src/models/User.js');
const { Seller, SELLER_APPROVAL_STATUSES } = await import('../src/models/Seller.js');
const { AdminRole } = await import('../src/models/AdminRole.js');
const { Listing, LISTING_STATUSES } = await import('../src/models/Listing.js');
const { Offer } = await import('../src/models/Offer.js');
const { Deal } = await import('../src/models/Deal.js');
const { Order, ORDER_STATUSES } = await import('../src/models/Order.js');
const { Delivery, DELIVERY_STATUSES, DELIVERY_PAYMENT_STATUSES } = await import('../src/models/Delivery.js');
const { DeliveryAssignment } = await import('../src/models/DeliveryAssignment.js');
const { DeliveryBoy, RIDER_VERIFICATION_STATUSES } = await import('../src/models/DeliveryBoy.js');
const { DeliveryPricing } = await import('../src/models/DeliveryPricing.js');
const { Vehicle, VEHICLE_TYPES } = await import('../src/models/Vehicle.js');
const { Transaction } = await import('../src/models/Transaction.js');
const { ScheduledJob } = await import('../src/models/ScheduledJob.js');
const { Notification } = await import('../src/models/Notification.js');
const { resetSeedCache } = await import('../src/config/seedDefaults.js');

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27112;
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
    tempDbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'swayysl-delivery-test-'));
    mongodProcess = await startLocalMongod(tempDbPath, TEST_PORT);
    uri = `mongodb://127.0.0.1:${TEST_PORT}/swayysl_delivery_test`;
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
});

async function registerAndLoginUser({ name, email, phone }) {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    phone,
    password: 'Password123',
    location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
  });
  assert.equal(res.status, 201);
  return {
    token: res.body.data.accessToken,
    user: res.body.data.user,
  };
}

async function createApprovedSellerAndHeavyListing() {
  const sellerAuth = await registerAndLoginUser({
    name: 'Apex Appliance Seller',
    email: 'seller.delivery@swayysl.in',
    phone: '+919800001111',
  });
  await User.updateOne(
    { _id: sellerAuth.user.id },
    {
      $addToSet: { roles: USER_ROLES.SELLER },
      $set: { activeRole: USER_ROLES.SELLER, sellerStatus: SELLER_STATUSES.APPROVED },
    }
  );
  await Seller.create({
    userId: sellerAuth.user.id,
    displayName: 'Apex Appliance Seller',
    businessName: 'Apex Electronics',
    city: 'Indore',
    state: 'Madhya Pradesh',
    pincode: '452001',
    approvalStatus: SELLER_APPROVAL_STATUSES.APPROVED,
    isActive: true,
    verifiedBadge: true,
  });

  const relogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'seller.delivery@swayysl.in', password: 'Password123' });
  const sellerSwitch = await request(app)
    .post('/api/users/switch-role')
    .set('Authorization', `Bearer ${relogin.body.data.accessToken}`)
    .send({ activeRole: USER_ROLES.SELLER });
  assert.equal(sellerSwitch.status, 200);
  const sellerToken = sellerSwitch.body.data.accessToken;

  const listing = await Listing.create({
    sellerId: sellerAuth.user.id,
    title: 'Whirlpool 340L Double Door Refrigerator',
    category: 'Home Appliances',
    description: 'Mint condition 340L frost-free refrigerator with stabilizer included.',
    condition: 'Like New',
    price: 22000,
    negotiable: true,
    priceType: 'Negotiable',
    checkoutEnabled: true,
    shippingWeightKg: 65,
    dimensions: { lengthCm: 75, widthCm: 72, heightCm: 165 },
    supportedDeliveryMethods: ['SWAYYSL_DELIVERY', 'SELF_PICKUP'],
    inventoryQuantity: 1,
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

  return { sellerToken, sellerUser: sellerAuth.user, listing };
}

async function setupAdminAndSuperAdmin() {
  const superAdmin = await User.create({
    name: 'Super Governor',
    email: 'super.delivery@swayysl.in',
    password: 'Password123',
    role: USER_ROLES.SUPER_ADMIN,
    roles: [USER_ROLES.SUPER_ADMIN],
    activeRole: USER_ROLES.SUPER_ADMIN,
  });
  const superLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'super.delivery@swayysl.in', password: 'Password123' });

  const adminUser = await User.create({
    name: 'Ops Delivery Admin',
    email: 'admin.delivery@swayysl.in',
    password: 'Password123',
    role: USER_ROLES.ADMIN,
    roles: [USER_ROLES.ADMIN],
    activeRole: USER_ROLES.ADMIN,
  });
  await AdminRole.create({
    userId: adminUser._id,
    assignedBy: superAdmin._id,
    roleTitle: 'Delivery Operations Lead',
    permissions: ['MANAGE_DELIVERIES', 'MANAGE_ORDERS_REFUNDS', 'VERIFY_SELLERS'],
  });
  const adminLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin.delivery@swayysl.in', password: 'Password123' });

  return {
    superAdmin,
    superToken: superLogin.body.data.accessToken,
    adminUser,
    adminToken: adminLogin.body.data.accessToken,
  };
}

describe('SWAYYSL Complete Customer-Controlled Delivery Booking & Assignment System', () => {
  it('enforces offer-to-order price lock, vehicle weight eligibility, zone checks, Razorpay verification, nearest rider dispatch, reject failover & OTP completion', async () => {
    const { sellerToken, sellerUser, listing } = await createApprovedSellerAndHeavyListing();
    const { adminToken, superToken } = await setupAdminAndSuperAdmin();

    const buyerAuth = await registerAndLoginUser({
      name: 'Rohan Buyer',
      email: 'rohan.buyer@swayysl.in',
      phone: '+919800002222',
    });

    // Public catalog of delivery vehicles (5 primary + legacy compatibility tiers) is accessible without login
    const publicVehRes = await request(app).get('/api/delivery/vehicles');
    assert.equal(publicVehRes.status, 200);
    assert.ok(publicVehRes.body.data.vehicles.length >= 5);
    const strangerAuth = await registerAndLoginUser({
      name: 'Stranger User',
      email: 'stranger.user@swayysl.in',
      phone: '+919800003333',
    });

    // 1. Negotiate and accept offer (Rs 19,500)
    const offerRes = await request(app)
      .post('/api/offers')
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({ listingId: listing._id.toString(), offeredPrice: 19500, note: 'Can pick up this week' });
    assert.equal(offerRes.status, 201);
    const offerId = offerRes.body.data.offer._id;

    const acceptRes = await request(app)
      .patch(`/api/offers/${offerId}/accept`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({});
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.body.data.offer.status, 'ACCEPTED');

    // Stranger cannot create order from another buyer's offer
    const hijackRes = await request(app)
      .post(`/api/orders/from-offer/${offerId}`)
      .set('Authorization', `Bearer ${strangerAuth.token}`)
      .send({});
    assert.equal(hijackRes.status, 403);

    // Buyer clicks "Proceed to Buy" -> locks price & status AWAITING_DELIVERY_SELECTION
    const procRes1 = await request(app)
      .post(`/api/orders/from-offer/${offerId}`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({});
    assert.equal(procRes1.status, 201);
    const createdOrder = procRes1.body.data.order;
    assert.equal(createdOrder.status, ORDER_STATUSES.AWAITING_DELIVERY_SELECTION);
    assert.equal(createdOrder.itemPrice, 19500);
    assert.equal(createdOrder.negotiatedPriceLocked, true);

    // Duplicate click returns existing order idempotently
    const procRes2 = await request(app)
      .post(`/api/orders/from-offer/${offerId}`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({});
    assert.equal(procRes2.status, 200);
    assert.equal(procRes2.body.data.idempotent, true);
    assert.equal(procRes2.body.data.order._id, createdOrder._id);

    // Unsupported delivery method on listing is blocked
    const badMethodRes = await request(app)
      .patch(`/api/orders/${createdOrder._id}/delivery-method`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({ deliveryMethod: 'SELLER_DELIVERY' });
    assert.equal(badMethodRes.status, 400);

    // Valid SWAYYSL_DELIVERY selection
    const methodRes = await request(app)
      .patch(`/api/orders/${createdOrder._id}/delivery-method`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({
        deliveryMethod: 'SWAYYSL_DELIVERY',
        shippingAddress: {
          fullName: 'Delivery Buyer',
          line1: '42 MG Road',
          city: 'Indore',
          state: 'Madhya Pradesh',
          pincode: '452001',
          phone: '9826012345',
        },
      });
    assert.equal(methodRes.status, 200);

    // 2. Quote Delivery: Heavy 65kg fridge blocks TWO_WHEELER & allows MINI_PICKUP
    const quoteRes = await request(app)
      .post('/api/delivery/quote')
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({
        orderId: createdOrder._id,
        dropoff: {
          city: 'Indore',
          state: 'Madhya Pradesh',
          pincode: '452001',
          lat: 22.7196,
          lng: 75.8577,
        },
      });
    assert.equal(quoteRes.status, 200);
    assert.equal(quoteRes.body.data.serviceable, true);
    const twoWheelerQuote = quoteRes.body.data.quotes.find((q) => q.vehicleType === 'TWO_WHEELER');
    const miniPickupQuote = quoteRes.body.data.quotes.find((q) => q.vehicleType === 'MINI_PICKUP');
    assert.equal(twoWheelerQuote.eligible, false);
    assert.equal(miniPickupQuote.eligible, true);
    assert.ok(miniPickupQuote.deliveryTotal >= 150);

    // Out-of-zone city without GPS throws 400; with GPS returns serviceable: false
    const badCoordRes = await request(app)
      .post('/api/delivery/quote')
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({
        orderId: createdOrder._id,
        dropoff: { city: 'Timbuktu', pincode: '999999' },
      });
    assert.equal(badCoordRes.status, 400);

    const outZoneRes = await request(app)
      .post('/api/delivery/quote')
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({
        orderId: createdOrder._id,
        dropoff: { city: 'Timbuktu', pincode: '999999', lat: 16.7666, lng: -3.0026 },
      });
    assert.equal(outZoneRes.status, 200);
    assert.equal(outZoneRes.body.data.serviceable, false);

    // Booking an ineligible TWO_WHEELER must be rejected by backend
    const badBookRes = await request(app)
      .post('/api/delivery/book')
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({
        orderId: createdOrder._id,
        vehicleType: 'TWO_WHEELER',
        dropoff: {
          fullName: 'Rohan Buyer',
          phone: '9800002222',
          addressLine: '42 Palasia Main Road',
          city: 'Indore',
          pincode: '452001',
          lat: 22.7196,
          lng: 75.8577,
        },
      });
    assert.equal(badBookRes.status, 400);

    // 3. Register two Riders (Rider Near @ 0.8km from pickup, Rider Far @ 6km) + test unverified online block
    const riderNearAuth = await registerAndLoginUser({
      name: 'Vikram Near Rider',
      email: 'rider.near@swayysl.in',
      phone: '+919800004444',
    });
    const riderFarAuth = await registerAndLoginUser({
      name: 'Arjun Far Rider',
      email: 'rider.far@swayysl.in',
      phone: '+919800005555',
    });

    const regNear = await request(app)
      .post('/api/delivery/rider/register')
      .set('Authorization', `Bearer ${riderNearAuth.token}`)
      .send({
        fullName: 'Vikram Near Rider',
        phone: '9800004444',
        city: 'Indore',
        serviceZones: ['Indore'],
        vehicleType: 'MINI_PICKUP',
        vehicleModel: 'Tata Ace Gold',
        registrationNumber: 'MP09TT1111',
        maxWeightKg: 800,
        documentType: 'DRIVING_LICENSE',
        documentNumber: 'MP0920250001111',
        lat: 22.751,
        lng: 75.892,
      });
    assert.equal(regNear.status, 201);

    // Unverified rider must NOT get RIDER role yet and is blocked from rider panel/operational routes until Admin approves
    const pendingRiderUser = await User.findById(riderNearAuth.user.id);
    assert.equal(pendingRiderUser.roles.includes(USER_ROLES.RIDER), false);
    assert.equal(pendingRiderUser.riderStatus, 'PENDING');

    const blockedRequests = await request(app)
      .get('/api/delivery/rider/requests')
      .set('Authorization', `Bearer ${riderNearAuth.token}`);
    assert.equal(blockedRequests.status, 403);

    const blockedOnline = await request(app)
      .patch('/api/delivery/rider/availability')
      .set('Authorization', `Bearer ${riderNearAuth.token}`)
      .send({ isOnline: true });
    assert.equal(blockedOnline.status, 403);

    const regFar = await request(app)
      .post('/api/delivery/rider/register')
      .set('Authorization', `Bearer ${riderFarAuth.token}`)
      .send({
        fullName: 'Arjun Far Rider',
        phone: '9800005555',
        city: 'Indore',
        serviceZones: ['Indore'],
        vehicleType: 'MINI_PICKUP',
        vehicleModel: 'Mahindra Jeeto',
        registrationNumber: 'MP09TT2222',
        maxWeightKg: 800,
        documentType: 'DRIVING_LICENSE',
        documentNumber: 'MP0920250002222',
        lat: 22.7,
        lng: 75.82,
      });
    assert.equal(regFar.status, 201);

    // Admin approves both riders -> ONLY NOW is RIDER role granted cleanly
    const approveNear = await request(app)
      .patch(`/api/admin/riders/${regNear.body.data.rider._id}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVED' });
    assert.equal(approveNear.status, 200);

    const approvedNearUser = await User.findById(riderNearAuth.user.id);
    assert.equal(approvedNearUser.roles.includes(USER_ROLES.RIDER), true);
    assert.equal(approvedNearUser.riderStatus, 'APPROVED');

    const approveFar = await request(app)
      .patch(`/api/admin/riders/${regFar.body.data.rider._id}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVED' });
    assert.equal(approveFar.status, 200);

    await request(app)
      .patch('/api/delivery/rider/availability')
      .set('Authorization', `Bearer ${riderNearAuth.token}`)
      .send({ isOnline: true, lat: 22.751, lng: 75.892 });
    await request(app)
      .patch('/api/delivery/rider/availability')
      .set('Authorization', `Bearer ${riderFarAuth.token}`)
      .send({ isOnline: true, lat: 22.7, lng: 75.82 });

    // 4. Book valid MINI_PICKUP -> Payment pending (NO rider assigned yet!)
    const bookRes = await request(app)
      .post('/api/delivery/book')
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({
        orderId: createdOrder._id,
        vehicleType: 'MINI_PICKUP',
        dropoff: {
          fullName: 'Rohan Buyer',
          phone: '9800002222',
          addressLine: '42 Palasia Main Road',
          city: 'Indore',
          pincode: '452001',
          lat: 22.7196,
          lng: 75.8577,
        },
        instructions: 'Call 10 mins prior',
        idempotencyKey: `key-${createdOrder._id}`,
      });
    assert.equal(bookRes.status, 201);
    const deliveryId = bookRes.body.data.delivery._id;
    assert.equal(bookRes.body.data.delivery.status, DELIVERY_STATUSES.PAYMENT_PENDING);
    assert.equal(bookRes.body.data.delivery.riderId, null);

    // Duplicate booking idempotency returns same booking
    const dupBookRes = await request(app)
      .post('/api/delivery/book')
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({
        orderId: createdOrder._id,
        vehicleType: 'MINI_PICKUP',
        dropoff: {
          fullName: 'Rohan Buyer',
          phone: '9800002222',
          addressLine: '42 Palasia Main Road',
          city: 'Indore',
          pincode: '452001',
          lat: 22.7196,
          lng: 75.8577,
        },
        idempotencyKey: `key-${createdOrder._id}`,
      });
    assert.equal(dupBookRes.status, 200);
    assert.equal(dupBookRes.body.data.idempotent, true);

    // 5. Razorpay Checkout Init & Signature Verification
    const prevKey = env.razorpayKeyId;
    const prevSecret = env.razorpayKeySecret;
    const prevFetch = globalThis.fetch;
    env.razorpayKeyId = 'rzp_test_del_key';
    env.razorpayKeySecret = 'rzp_test_del_secret';
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ id: 'order_rzp_del_999', status: 'created' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    let initData;
    try {
      const initRes = await request(app)
        .post(`/api/delivery/${deliveryId}/payment/initiate`)
        .set('Authorization', `Bearer ${buyerAuth.token}`)
        .send({});
      assert.equal(initRes.status, 200);
      initData = initRes.body.data;
      assert.equal(initData.razorpayOrderId, 'order_rzp_del_999');

      // Invalid signature rejected
      const badVerify = await request(app)
        .post(`/api/delivery/${deliveryId}/payment/verify`)
        .set('Authorization', `Bearer ${buyerAuth.token}`)
        .send({
          razorpayOrderId: 'order_rzp_del_999',
          razorpayPaymentId: 'pay_rzp_del_888',
          razorpaySignature: '0'.repeat(64),
        });
      assert.equal(badVerify.status, 400);

      // Valid HMAC triggers dispatch to Nearest Rider (Vikram Near Rider) in RIDER_ASSIGNED state
      const validSig = crypto
        .createHmac('sha256', env.razorpayKeySecret)
        .update('order_rzp_del_999|pay_rzp_del_888')
        .digest('hex');
      const verifyRes = await request(app)
        .post(`/api/delivery/${deliveryId}/payment/verify`)
        .set('Authorization', `Bearer ${buyerAuth.token}`)
        .send({
          razorpayOrderId: 'order_rzp_del_999',
          razorpayPaymentId: 'pay_rzp_del_888',
          razorpaySignature: validSig,
        });
      assert.equal(verifyRes.status, 200);
      assert.equal(verifyRes.body.data.delivery.paymentStatus, DELIVERY_PAYMENT_STATUSES.PAID);
      assert.equal(verifyRes.body.data.delivery.status, DELIVERY_STATUSES.DELIVERY_REQUESTED);
      assert.equal(verifyRes.body.data.delivery.riderId, null);
    } finally {
      env.razorpayKeyId = prevKey;
      env.razorpayKeySecret = prevSecret;
      globalThis.fetch = prevFetch;
    }

    // 6. Buyer CANNOT view eligible riders or assign a delivery boy (403); Seller reviews -> accepts -> views eligible riders -> manually assigns Near Rider
    const buyerForbiddenEligible = await request(app)
      .get(`/api/delivery/${deliveryId}/eligible-riders`)
      .set('Authorization', `Bearer ${buyerAuth.token}`);
    assert.equal(buyerForbiddenEligible.status, 403);

    const sellerAcceptRes = await request(app)
      .post(`/api/delivery/${deliveryId}/seller-accept`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({});
    assert.equal(sellerAcceptRes.status, 200);
    assert.equal(sellerAcceptRes.body.data.delivery.status, DELIVERY_STATUSES.SELLER_ACCEPTED);

    const eligibleListRes = await request(app)
      .get(`/api/delivery/${deliveryId}/eligible-riders`)
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(eligibleListRes.status, 200);
    assert.equal(eligibleListRes.body.data.eligibleRiders.length, 2);
    assert.equal(eligibleListRes.body.data.eligibleRiders[0]._id, regNear.body.data.rider._id);

    const assignNearRes = await request(app)
      .post(`/api/delivery/${deliveryId}/assign`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: regNear.body.data.rider._id, reason: 'Seller chose nearest Mini Pickup' });
    assert.equal(assignNearRes.status, 200);
    assert.equal(assignNearRes.body.data.delivery.status, DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED);
    assert.equal(
      assignNearRes.body.data.delivery.riderUserId.toString(),
      riderNearAuth.user.id
    );

    const assignmentCreated = await DeliveryAssignment.findOne({ deliveryId });
    assert.ok(assignmentCreated);
    assert.equal(assignmentCreated.assignmentStatus, 'DELIVERY_BOY_ASSIGNED');

    // Unrelated rider blocked from stealing accept; Near rider rejects -> Seller manually reassigns Far Rider (no auto-dispatch)
    const stealRes = await request(app)
      .post(`/api/delivery/${deliveryId}/accept`)
      .set('Authorization', `Bearer ${riderFarAuth.token}`)
      .send({});
    assert.equal(stealRes.status, 409);

    const rejRes = await request(app)
      .post(`/api/delivery/${deliveryId}/reject`)
      .set('Authorization', `Bearer ${riderNearAuth.token}`)
      .send({ reason: 'Flat tire near pickup' });
    assert.equal(rejRes.status, 200);
    assert.equal(rejRes.body.data.delivery.status, DELIVERY_STATUSES.ASSIGNMENT_REJECTED);
    assert.equal(rejRes.body.data.delivery.riderId, null);

    const reassignFarRes = await request(app)
      .post(`/api/delivery/${deliveryId}/assign`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: regFar.body.data.rider._id, reason: 'Reassigned by Seller after decline' });
    assert.equal(reassignFarRes.status, 200);
    assert.equal(reassignFarRes.body.data.delivery.riderUserId.toString(), riderFarAuth.user.id);

    // Assigned Far Rider accepts -> status ASSIGNMENT_ACCEPTED, Seller sees Pickup OTP, Buyer does NOT see Pickup OTP
    const accRes = await request(app)
      .post(`/api/delivery/${deliveryId}/accept`)
      .set('Authorization', `Bearer ${riderFarAuth.token}`)
      .send({});
    assert.equal(accRes.status, 200);
    assert.equal(accRes.body.data.delivery.status, DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED);

    // Stranger IDOR blocked
    const idorRes = await request(app)
      .get(`/api/delivery/${deliveryId}`)
      .set('Authorization', `Bearer ${strangerAuth.token}`);
    assert.equal(idorRes.status, 403);

    const sellerDelRes = await request(app)
      .get('/api/delivery/seller/orders')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(sellerDelRes.status, 200);
    const sellerView = sellerDelRes.body.data.deliveries.find((d) => d._id === deliveryId);
    assert.ok(sellerView.pickupOtp, 'Seller must receive Pickup OTP after rider acceptance');
    assert.equal(sellerView.deliveryOtp, undefined, 'Seller must never see Customer Delivery OTP');

    const buyerViewBeforePickup = await request(app)
      .get(`/api/delivery/${deliveryId}`)
      .set('Authorization', `Bearer ${buyerAuth.token}`);
    assert.equal(buyerViewBeforePickup.body.data.delivery.pickupOtp, undefined, 'Buyer must never see Pickup OTP');

    // 7. Reached pickup -> wrong OTP rejected -> valid Pickup OTP marks PICKED_UP & generates Delivery OTP
    await request(app)
      .post(`/api/delivery/${deliveryId}/reached-pickup`)
      .set('Authorization', `Bearer ${riderFarAuth.token}`)
      .send({ lat: 22.753, lng: 75.893 });

    const wrongPickupOtp = await request(app)
      .post(`/api/delivery/${deliveryId}/pickup`)
      .set('Authorization', `Bearer ${riderFarAuth.token}`)
      .send({ otp: '000000' });
    assert.equal(wrongPickupOtp.status, 400);

    const goodPickupOtp = await request(app)
      .post(`/api/delivery/${deliveryId}/pickup`)
      .set('Authorization', `Bearer ${riderFarAuth.token}`)
      .send({ otp: sellerView.pickupOtp, lat: 22.753, lng: 75.893 });
    assert.equal(goodPickupOtp.status, 200);
    assert.equal(goodPickupOtp.body.data.delivery.status, DELIVERY_STATUSES.PICKED_UP);

    // Transit + GPS tracking update
    const transitRes = await request(app)
      .post(`/api/delivery/${deliveryId}/transit`)
      .set('Authorization', `Bearer ${riderFarAuth.token}`)
      .send({ status: 'OUT_FOR_DELIVERY', lat: 22.735, lng: 75.875, speedKmH: 32 });
    assert.equal(transitRes.status, 200);
    assert.equal(transitRes.body.data.delivery.status, DELIVERY_STATUSES.OUT_FOR_DELIVERY);

    // Buyer now sees doorstep Delivery OTP
    const buyerViewAfterPickup = await request(app)
      .get(`/api/delivery/${deliveryId}`)
      .set('Authorization', `Bearer ${buyerAuth.token}`);
    const buyerOtp = buyerViewAfterPickup.body.data.delivery.deliveryOtp;
    assert.ok(buyerOtp, 'Buyer must receive Delivery OTP after pickup handover');

    // Complete with Delivery OTP -> settles rider earnings & marks Listing SOLD
    const completeRes = await request(app)
      .post(`/api/delivery/${deliveryId}/verify-otp`)
      .set('Authorization', `Bearer ${riderFarAuth.token}`)
      .send({ otp: buyerOtp, proofNote: 'Delivered safely upstairs' });
    assert.equal(completeRes.status, 200);
    assert.equal(completeRes.body.data.delivery.status, DELIVERY_STATUSES.DELIVERED);
    assert.ok(completeRes.body.data.delivery.riderEarningAmount > 0);
    assert.ok(completeRes.body.data.delivery.riderEarning > 0);

    const finalListing = await Listing.findById(listing._id);
    const finalOrder = await Order.findById(createdOrder._id);
    const finalRider = await DeliveryBoy.findById(regFar.body.data.rider._id);
    assert.equal(finalListing.status, LISTING_STATUSES.SOLD);
    assert.equal(finalOrder.status, ORDER_STATUSES.DELIVERED);
    assert.equal(finalRider.isAvailable, true);
    assert.equal(finalRider.activeDeliveryId, null);
    assert.ok(finalRider.totalEarnings > 0);
    assert.ok(finalRider.deliveryHistory.length >= 1);

    const completedAssignment = await DeliveryAssignment.findOne({
      deliveryId,
      assignmentStatus: 'DELIVERED',
    });
    assert.ok(completedAssignment);
    assert.equal(completedAssignment.proofOfDelivery.otpVerified, true);

    // Super Admin global delivery pricing governance check + buyer 403 block
    const blockedSuperCfg = await request(app)
      .put('/api/super-admin/delivery-pricing')
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({ platformDeliveryFeeRate: 0.2 });
    assert.equal(blockedSuperCfg.status, 403);

    const superCfg = await request(app)
      .put('/api/super-admin/delivery-pricing')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ platformDeliveryFeeRate: 0.12, allowCodDelivery: false });
    assert.equal(superCfg.status, 200);
    assert.equal(superCfg.body.data.pricingConfig.platformDeliveryFeeRate, 0.12);
  });

  it('queues PENDING_ASSIGNMENT when no riders are online, supports Admin manual assignment, cancellation refund & webhook reconciliation', async () => {
    const { sellerUser, listing } = await createApprovedSellerAndHeavyListing();
    const { adminToken } = await setupAdminAndSuperAdmin();
    const buyerAuth = await registerAndLoginUser({
      name: 'Neha Buyer',
      email: 'neha.buyer@swayysl.in',
      phone: '+919800006666',
    });

    const offer = await Offer.create({
      listingId: listing._id,
      sellerId: sellerUser.id,
      buyerId: buyerAuth.user.id,
      originalListingPrice: 22000,
      offeredPrice: 20000,
      status: 'ACCEPTED',
      expiresAt: new Date(Date.now() + 86400000),
    });

    const ordRes = await request(app)
      .post(`/api/orders/from-offer/${offer._id}`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({});
    assert.equal(ordRes.status, 201);
    const orderId = ordRes.body.data.order._id;

    const bookRes = await request(app)
      .post('/api/delivery/book')
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({
        orderId,
        vehicleType: 'LARGE_TRANSPORT',
        dropoff: {
          fullName: 'Neha Buyer',
          phone: '9800006666',
          addressLine: '18 MG Road',
          city: 'Indore',
          pincode: '452001',
          lat: 22.7196,
          lng: 75.8577,
        },
      });
    assert.equal(bookRes.status, 201);
    const deliveryId = bookRes.body.data.delivery._id;

    // Pay via Razorpay with NO online riders available -> stays PENDING_ASSIGNMENT cleanly
    const prevKey = env.razorpayKeyId;
    const prevSecret = env.razorpayKeySecret;
    const prevWh = env.razorpayWebhookSecret;
    const prevFetch = globalThis.fetch;
    env.razorpayKeyId = 'rzp_test_queue_key';
    env.razorpayKeySecret = 'rzp_test_queue_secret';
    env.razorpayWebhookSecret = 'whsec_delivery_test_secret';
    globalThis.fetch = async (url) => {
      if (String(url).includes('/refunds')) {
        return new Response(JSON.stringify({ id: 'rfnd_del_123', status: 'created' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ id: 'order_rzp_queue_1', status: 'created' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    try {
      await request(app)
        .post(`/api/delivery/${deliveryId}/payment/initiate`)
        .set('Authorization', `Bearer ${buyerAuth.token}`)
        .send({});
      const sig = crypto
        .createHmac('sha256', env.razorpayKeySecret)
        .update('order_rzp_queue_1|pay_rzp_queue_1')
        .digest('hex');
      const paidRes = await request(app)
        .post(`/api/delivery/${deliveryId}/payment/verify`)
        .set('Authorization', `Bearer ${buyerAuth.token}`)
        .send({
          razorpayOrderId: 'order_rzp_queue_1',
          razorpayPaymentId: 'pay_rzp_queue_1',
          razorpaySignature: sig,
        });
      assert.equal(paidRes.status, 200);
      assert.equal(paidRes.body.data.delivery.status, DELIVERY_STATUSES.DELIVERY_REQUESTED);
      assert.equal(paidRes.body.data.delivery.riderId, null);

      // Register & verify rider and bring online, then Admin assigns manually
      const riderAuth = await registerAndLoginUser({
        name: 'Karan Cargo',
        email: 'karan.cargo@swayysl.in',
        phone: '+919800007777',
      });
      const rReg = await request(app)
        .post('/api/delivery/rider/register')
        .set('Authorization', `Bearer ${riderAuth.token}`)
        .send({
          fullName: 'Karan Cargo',
          phone: '9800007777',
          city: 'Indore',
          serviceZones: ['Indore'],
          vehicleType: 'LARGE_TRANSPORT',
          registrationNumber: 'MP09HV9999',
          maxWeightKg: 2500,
        });
      await request(app)
        .patch(`/api/admin/riders/${rReg.body.data.rider._id}/verify`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ decision: 'APPROVED' });
      await request(app)
        .patch('/api/delivery/rider/availability')
        .set('Authorization', `Bearer ${riderAuth.token}`)
        .send({ isOnline: true, lat: 22.752, lng: 75.893 });

      const manualAssign = await request(app)
        .patch(`/api/admin/deliveries/${deliveryId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ riderId: rReg.body.data.rider._id, reason: 'Manual urgent allocation' });
      assert.equal(manualAssign.status, 200);
      assert.equal(manualAssign.body.data.delivery.status, DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED);

      // Buyer cancels before pickup -> REFUND_PENDING + Transaction + Webhook marks REFUNDED
      const cancelRes = await request(app)
        .post(`/api/delivery/${deliveryId}/cancel`)
        .set('Authorization', `Bearer ${buyerAuth.token}`)
        .send({ reason: 'Changed schedule' });
      assert.equal(cancelRes.status, 200);
      assert.equal(cancelRes.body.data.delivery.status, DELIVERY_STATUSES.REFUND_PENDING);

      const refundEvt = {
        event: 'refund.processed',
        payload: {
          refund: {
            entity: {
              id: 'rfnd_del_123',
              payment_id: 'pay_rzp_queue_1',
              order_id: 'order_rzp_queue_1',
              amount: Math.round(cancelRes.body.data.delivery.paidAmount * 100),
            },
          },
        },
      };
      const rawRefund = JSON.stringify(refundEvt);
      const whSig = crypto
        .createHmac('sha256', env.razorpayWebhookSecret)
        .update(rawRefund)
        .digest('hex');
      const whRes = await request(app)
        .post('/api/payments/razorpay/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', whSig)
        .send(rawRefund);
      assert.equal(whRes.status, 200);
      assert.equal(whRes.body.data.processed, true);

      const finalDelivery = await Delivery.findById(deliveryId);
      assert.equal(finalDelivery.status, DELIVERY_STATUSES.REFUNDED);
      assert.equal(finalDelivery.paymentStatus, DELIVERY_PAYMENT_STATUSES.REFUNDED);
      assert.equal(finalDelivery.refundStatus, 'COMPLETED');
    } finally {
      env.razorpayKeyId = prevKey;
      env.razorpayKeySecret = prevSecret;
      env.razorpayWebhookSecret = prevWh;
      globalThis.fetch = prevFetch;
    }
  });

  it('requires Admin approval before registering a new public Delivery Partner account and notifies Admin immediately', async () => {
    const { adminUser, superAdmin, adminToken } = await setupAdminAndSuperAdmin();

    // 1. Public rider submits registration request (NO User created yet!)
    const applyRes = await request(app)
      .post('/api/delivery/rider/apply')
      .send({
        fullName: 'Darshan Courier',
        email: 'darshan.rider@swayysl.in',
        password: 'DarshanPassword123',
        phone: '+919822223333',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pincode: '452001',
        serviceZones: ['Indore'],
        vehicleType: 'TWO_WHEELER',
        vehicleModel: 'Honda Activa 6G',
        registrationNumber: 'MP09SC4455',
        maxWeightKg: 15,
        lat: 22.7196,
        lng: 75.8577,
      });
    assert.equal(applyRes.status, 201);
    const appDoc = applyRes.body.data.application;
    assert.equal(appDoc.verificationStatus, RIDER_VERIFICATION_STATUSES.PENDING);
    assert.equal(appDoc.pendingPasswordHash, undefined);

    // Ensure NO User document was created prior to Admin approval
    const noUserYet = await User.findOne({ email: 'darshan.rider@swayysl.in' });
    assert.equal(noUserYet, null);

    // Ensure Admin & SuperAdmin received notifications about the request
    const adminNotifications = await Notification.find({
      userId: { $in: [adminUser._id, superAdmin._id] },
    }).lean();
    assert.ok(adminNotifications.length >= 2);
    assert.ok(adminNotifications.some((n) => /Darshan Courier/i.test(n.body)));

    // 2. Login must FAIL while request is pending Admin approval
    const blockedLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'darshan.rider@swayysl.in', password: 'DarshanPassword123' });
    assert.equal(blockedLogin.status, 401);

    // Status lookup returns PENDING cleanly
    const pendingStatusRes = await request(app)
      .post('/api/delivery/rider/application-status')
      .send({ email: 'darshan.rider@swayysl.in' });
    assert.equal(pendingStatusRes.status, 200);
    assert.equal(pendingStatusRes.body.data.status, RIDER_VERIFICATION_STATUSES.PENDING);

    // 3. Admin views pre-registration request queue without leaking password hashes
    const adminListRes = await request(app)
      .get('/api/admin/riders')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(adminListRes.status, 200);
    const foundApp = adminListRes.body.data.riders.find((r) => String(r._id) === String(appDoc._id));
    assert.ok(foundApp);
    assert.equal(foundApp.isPreRegistrationRequest, true);
    assert.equal(foundApp.pendingPasswordHash, undefined);

    // 4. Rejecting a pre-registration request leaves User unregistered and surfaces reason
    const rejectApplyRes = await request(app)
      .post('/api/delivery/rider/apply')
      .send({
        fullName: 'Ravi Rejected',
        email: 'ravi.reject@swayysl.in',
        password: 'RaviPassword123',
        phone: '+919811110000',
        city: 'Indore',
        serviceZones: ['Indore'],
        vehicleType: 'TWO_WHEELER',
        registrationNumber: 'MP09RJ0001',
        maxWeightKg: 15,
      });
    assert.equal(rejectApplyRes.status, 201);
    const rejectId = rejectApplyRes.body.data.application._id;

    const rejectRes = await request(app)
      .patch(`/api/admin/riders/${rejectId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'REJECTED', reason: 'Unclear driving license' });
    assert.equal(rejectRes.status, 200);
    assert.equal(await User.findOne({ email: 'ravi.reject@swayysl.in' }), null);

    const rejectedStatusRes = await request(app)
      .post('/api/delivery/rider/application-status')
      .send({ email: 'ravi.reject@swayysl.in' });
    assert.equal(rejectedStatusRes.status, 200);
    assert.equal(rejectedStatusRes.body.data.status, RIDER_VERIFICATION_STATUSES.REJECTED);
    assert.equal(rejectedStatusRes.body.data.rejectionReason, 'Unclear driving license');

    // 5. Admin approves Darshan -> provisions User (BUYER + RIDER), clears pending hash, allows login & /rider/requests
    const approveRes = await request(app)
      .patch(`/api/admin/riders/${appDoc._id}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVED' });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.rider.verificationStatus, RIDER_VERIFICATION_STATUSES.APPROVED);

    const createdUser = await User.findOne({ email: 'darshan.rider@swayysl.in' });
    assert.ok(createdUser);
    assert.ok(createdUser.roles.includes(USER_ROLES.BUYER));
    assert.ok(createdUser.roles.includes(USER_ROLES.RIDER));
    assert.equal(createdUser.riderStatus, 'APPROVED');

    const updatedApp = await DeliveryBoy.findById(appDoc._id).select('+pendingPasswordHash');
    assert.equal(String(updatedApp.userId), String(createdUser._id));
    assert.equal(updatedApp.pendingPasswordHash, '');

    // 6. Darshan can now sign in with submitted credentials and open Rider Panel APIs
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'darshan.rider@swayysl.in', password: 'DarshanPassword123' });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.body.data.accessToken);

    const riderRequestsRes = await request(app)
      .get('/api/delivery/rider/requests')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`);
    assert.equal(riderRequestsRes.status, 200);
  });

  it('returns roleInConversation in thread fetch and lets buyer Proceed to Buy from a CONFIRMED deal in chat', async () => {
    const { sellerToken, sellerUser, listing } = await createApprovedSellerAndHeavyListing();
    const buyerAuth = await registerAndLoginUser({
      name: 'Chat Deal Buyer',
      email: 'chat.deal.buyer@swayysl.in',
      phone: '+919844445555',
    });

    // Buyer sends enquiry to start chat conversation
    const enqRes = await request(app)
      .post(`/api/listings/${listing._id}/enquire`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({ text: 'Interested in this fridge, can we confirm at 16500?' });
    assert.equal(enqRes.status, 201);
    const convId = enqRes.body.data.conversation._id;

    // Verify GET /api/messages/:conversationId returns roleInConversation accurately for both sides
    const buyerMsgRes = await request(app)
      .get(`/api/messages/${convId}`)
      .set('Authorization', `Bearer ${buyerAuth.token}`);
    assert.equal(buyerMsgRes.status, 200);
    assert.equal(buyerMsgRes.body.data.conversation.roleInConversation, 'buyer');

    const sellerMsgRes = await request(app)
      .get(`/api/messages/${convId}`)
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(sellerMsgRes.status, 200);
    assert.equal(sellerMsgRes.body.data.conversation.roleInConversation, 'seller');

    // Buyer initiates a deal -> Seller confirms -> Deal becomes SELLER_CONFIRMED
    const createDealRes = await request(app)
      .post('/api/deals')
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({ listingId: listing._id, conversationId: convId, finalAgreedPrice: 16500 });
    assert.equal(createDealRes.status, 201);
    const dealId = createDealRes.body.data.deal._id;

    const beforeSellerConfirm = await request(app)
      .post(`/api/orders/from-deal/${dealId}`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({});
    assert.equal(beforeSellerConfirm.status, 400);

    const unauthorizedBuyer = await registerAndLoginUser({
      name: 'Unauthorized Deal Buyer',
      email: 'unauthorized.deal.buyer@swayysl.in',
      phone: '+919844445556',
    });
    const unauthorizedBuyerOrder = await request(app)
      .post(`/api/orders/from-deal/${dealId}`)
      .set('Authorization', `Bearer ${unauthorizedBuyer.token}`)
      .send({});
    assert.equal(unauthorizedBuyerOrder.status, 403);

    const otherSeller = await registerAndLoginUser({
      name: 'Other Approved Seller',
      email: 'other.deal.seller@swayysl.in',
      phone: '+919800001112',
    });
    await User.updateOne(
      { _id: otherSeller.user.id },
      {
        $addToSet: { roles: USER_ROLES.SELLER },
        $set: { activeRole: USER_ROLES.SELLER, sellerStatus: SELLER_STATUSES.APPROVED },
      }
    );
    await Seller.create({
      userId: otherSeller.user.id,
      displayName: 'Other Approved Seller',
      approvalStatus: SELLER_APPROVAL_STATUSES.APPROVED,
      isActive: true,
    });
    const otherSellerLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'other.deal.seller@swayysl.in', password: 'Password123' });
    const otherSellerSwitch = await request(app)
      .post('/api/users/switch-role')
      .set('Authorization', `Bearer ${otherSellerLogin.body.data.accessToken}`)
      .send({ activeRole: USER_ROLES.SELLER });
    assert.equal(otherSellerSwitch.status, 200);
    const unauthorizedSellerConfirm = await request(app)
      .patch(`/api/deals/${dealId}/seller-confirm`)
      .set('Authorization', `Bearer ${otherSellerSwitch.body.data.accessToken}`)
      .send({ agreedPrice: 16500 });
    assert.equal(unauthorizedSellerConfirm.status, 403);

    const wrongPriceConfirm = await request(app)
      .patch(`/api/deals/${dealId}/seller-confirm`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ agreedPrice: 16000 });
    assert.equal(wrongPriceConfirm.status, 409);

    const confirmDealRes = await request(app)
      .patch(`/api/deals/${dealId}/seller-confirm`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ agreedPrice: 16500 });
    assert.equal(confirmDealRes.status, 200);
    assert.equal(confirmDealRes.body.data.deal.status, 'SELLER_CONFIRMED');
    assert.equal(confirmDealRes.body.data.deal.confirmedBy, sellerUser.id);
    assert.equal(confirmDealRes.body.data.deal.agreedPrice, 16500);

    const duplicateConfirmRes = await request(app)
      .patch(`/api/deals/${dealId}/seller-confirm`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ agreedPrice: 16500 });
    assert.equal(duplicateConfirmRes.status, 200);
    assert.equal(duplicateConfirmRes.body.data.deal.status, 'SELLER_CONFIRMED');

    // A prior interrupted request can leave the deal in CUSTOMER_PROCEEDING before an Order exists.
    // Retrying must resume creation instead of failing the deal-state check.
    await Deal.updateOne(
      { _id: dealId },
      {
        $set: {
          status: 'CUSTOMER_PROCEEDING',
          customerProceededAt: new Date(Date.now() - 60_000),
        },
      }
    );

    // Concurrent buyer clicks create only one locked order and return it idempotently
    const [firstOrderRes, secondOrderRes] = await Promise.all([
      request(app)
        .post(`/api/orders/from-deal/${dealId}`)
        .set('Authorization', `Bearer ${buyerAuth.token}`)
        .send({}),
      request(app)
        .post(`/api/orders/from-deal/${dealId}`)
        .set('Authorization', `Bearer ${buyerAuth.token}`)
        .send({}),
    ]);
    assert.deepEqual(
      [firstOrderRes.status, secondOrderRes.status].sort(),
      [200, 201],
      JSON.stringify([firstOrderRes.body, secondOrderRes.body])
    );
    const orderRes = firstOrderRes.status === 201 ? firstOrderRes : secondOrderRes;
    const createdOrder = orderRes.body.data.order;
    assert.equal(createdOrder.status, ORDER_STATUSES.AWAITING_DELIVERY_SELECTION);
    assert.equal(createdOrder.itemPrice, 16500);
    assert.equal(createdOrder.negotiatedPriceLocked, true);
    assert.equal(String(createdOrder.dealId), String(dealId));
    assert.equal(await Order.countDocuments({ dealId }), 1);

    // A later click also returns 200 with the exact same order without double stock subtraction
    const idemRes = await request(app)
      .post(`/api/orders/from-deal/${dealId}`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({});
    assert.equal(idemRes.status, 200);
    assert.equal(idemRes.body.data.idempotent, true);
    assert.equal(String(idemRes.body.data.order._id), String(createdOrder._id));

    const buyerOrdersRes = await request(app)
      .get('/api/orders/buyer')
      .set('Authorization', `Bearer ${buyerAuth.token}`);
    assert.equal(buyerOrdersRes.status, 200);
    assert.ok(buyerOrdersRes.body.data.orders.some((order) => String(order._id) === String(createdOrder._id)));
    const sellerOrdersRes = await request(app)
      .get('/api/orders/seller')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(sellerOrdersRes.status, 200);
    assert.ok(sellerOrdersRes.body.data.items.some((order) => String(order._id) === String(createdOrder._id)));

    // Offline dual-completion cannot double-deduct stock once online/delivery order is active
    const dupCompleteRes = await request(app)
      .patch(`/api/deals/${dealId}/confirm`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({});
    assert.equal(dupCompleteRes.status, 409);

    // Listing consumed cleanly (0 remaining, 0 dangling reservedQuantity)
    const freshListing = await Listing.findById(listing._id);
    assert.equal(freshListing.inventoryQuantity, 0);
    assert.equal(freshListing.reservedQuantity, 0);
  });

  it('prevents spurious 409 Conflicts on POST /api/orders/from-deal/:dealId across legacy CONFIRMED deals, same-buyer open orders, and cancelled retries', async () => {
    const { sellerToken, sellerUser, listing } = await createApprovedSellerAndHeavyListing();
    const buyerAuth = await registerAndLoginUser({
      name: 'Retry Deal Buyer',
      email: 'retry.deal.buyer@swayysl.in',
      phone: '+919844446666',
    });

    // Enable online checkout so we can simulate an abandoned unpaid Buy Now order before deal confirmation
    await Listing.updateOne({ _id: listing._id }, { $set: { checkoutEnabled: true } });

    const buyNowRes = await request(app)
      .post(`/api/orders/listing/${listing._id}`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({
        quantity: 1,
        paymentMethod: 'RAZORPAY',
        paymentPreference: 'UPI',
        onlineCheckoutFlow: true,
        fullName: 'Retry Deal Buyer',
        line1: '101 MG Road',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pincode: '452001',
        phone: '9844446666',
      });
    assert.equal(buyNowRes.status, 201, JSON.stringify(buyNowRes.body));

    // Legacy / CONFIRMED deal record (e.g., confirmedBy unset while sellerConfirmedAt is present)
    const legacyDeal = await Deal.create({
      dealNumber: `DEAL-${Date.now()}-LEG`,
      listingId: listing._id,
      buyerId: buyerAuth.user.id,
      sellerId: sellerUser.id,
      initiatedBy: buyerAuth.user.id,
      initiatedByRole: 'BUYER',
      finalAgreedPrice: 17000,
      agreedPrice: 17000,
      currency: 'INR',
      status: 'CONFIRMED',
      completionStatus: 'NEGOTIATED',
      buyerConfirmedAt: new Date(),
      sellerConfirmedAt: new Date(),
      confirmedBy: null,
      confirmedAt: new Date(),
    });

    // Supersedes same buyer's unpaid PENDING_PAYMENT Buy Now order seamlessly instead of 409
    const firstFromDeal = await request(app)
      .post(`/api/orders/from-deal/${legacyDeal._id}`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({});
    assert.equal(firstFromDeal.status, 201, JSON.stringify(firstFromDeal.body));
    assert.equal(firstFromDeal.body.data.order.itemPrice, 17000);

    // If that unpaid order fails payment, retrying from-deal cleanly creates a fresh order without E11000 / 409
    const failRes = await request(app)
      .post(`/api/orders/${firstFromDeal.body.data.order._id}/payment/fail`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({ reason: 'User closed payment popup' });
    assert.equal(failRes.status, 200, JSON.stringify(failRes.body));

    const retryFromDeal = await request(app)
      .post(`/api/orders/from-deal/${legacyDeal._id}`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({});
    assert.equal(retryFromDeal.status, 201, JSON.stringify(retryFromDeal.body));
    assert.notEqual(
      String(retryFromDeal.body.data.order._id),
      String(firstFromDeal.body.data.order._id)
    );

    // True cross-buyer conflict on a single-unit listing MUST still return 409
    const secondBuyer = await registerAndLoginUser({
      name: 'Second Deal Buyer',
      email: 'second.deal.buyer@swayysl.in',
      phone: '+919844447777',
    });
    const competingDeal = await Deal.create({
      dealNumber: `DEAL-${Date.now()}-COMP`,
      listingId: listing._id,
      buyerId: secondBuyer.user.id,
      sellerId: sellerUser.id,
      initiatedBy: secondBuyer.user.id,
      initiatedByRole: 'BUYER',
      finalAgreedPrice: 17500,
      agreedPrice: 17500,
      currency: 'INR',
      status: 'SELLER_CONFIRMED',
      completionStatus: 'SELLER_CONFIRMED',
      buyerConfirmedAt: new Date(),
      sellerConfirmedAt: new Date(),
      confirmedBy: sellerUser.id,
    });
    const conflictRes = await request(app)
      .post(`/api/orders/from-deal/${competingDeal._id}`)
      .set('Authorization', `Bearer ${secondBuyer.token}`)
      .send({});
    assert.equal(conflictRes.status, 409);

    assert.ok(sellerToken);
  });

  it('allows POST /api/deals confirmation request even after stale closed/expired activeDealKey and when the same buyer holds an accepted offer reservation', async () => {
    const { sellerToken, sellerUser, listing } = await createApprovedSellerAndHeavyListing();
    const buyerAuth = await registerAndLoginUser({
      name: 'Deal Request Buyer',
      email: 'deal.req.buyer@swayysl.in',
      phone: '+919844448888',
    });

    const enqRes = await request(app)
      .post(`/api/listings/${listing._id}/enquire`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({ text: 'Can we confirm deal on this fridge?' });
    assert.equal(enqRes.status, 201);
    const convId = enqRes.body.data.conversation._id;

    // Seed a closed deal that still holds stale activeDealKey
    await Deal.create({
      dealNumber: `DEAL-${Date.now()}-STALE`,
      listingId: listing._id,
      buyerId: buyerAuth.user.id,
      sellerId: sellerUser.id,
      conversationId: convId,
      initiatedBy: buyerAuth.user.id,
      initiatedByRole: 'BUYER',
      finalAgreedPrice: 18000,
      currency: 'INR',
      status: 'CANCELLED',
      completionStatus: 'CANCELLED',
      activeDealKey: `${listing._id}:${convId}`,
    });

    // Buyer submits & seller accepts an offer (reserves listing to RESERVED for this buyer),
    // with offer.conversationId omitted to test fallback matching
    const offerRes = await request(app)
      .post('/api/offers')
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({ listingId: listing._id, offeredPrice: 16800, note: 'Final offer' });
    assert.equal(offerRes.status, 201);
    const offerId = offerRes.body.data.offer._id;

    const acceptRes = await request(app)
      .patch(`/api/offers/${offerId}/accept`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({});
    assert.equal(acceptRes.status, 200);
    await Offer.updateOne({ _id: offerId }, { $unset: { conversationId: 1 } });

    // Buyer clicks Send confirmation request -> clears stale activeDealKey & succeeds (201)
    const dealReqRes = await request(app)
      .post('/api/deals')
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({
        listingId: listing._id,
        conversationId: convId,
        finalAgreedPrice: 16800,
        offerId,
      });
    assert.equal(dealReqRes.status, 201, JSON.stringify(dealReqRes.body));
    const dealId = dealReqRes.body.data.deal._id;

    // Seller confirms the deal cleanly without double-reservation 409
    const sellerConfirmRes = await request(app)
      .patch(`/api/deals/${dealId}/seller-confirm`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ agreedPrice: 16800 });
    assert.equal(sellerConfirmRes.status, 200, JSON.stringify(sellerConfirmRes.body));
    assert.equal(sellerConfirmRes.body.data.deal.status, 'SELLER_CONFIRMED');

    // Buyer proceeds to buy cleanly (201) using existing offer reservation
    const orderRes = await request(app)
      .post(`/api/orders/from-deal/${dealId}`)
      .set('Authorization', `Bearer ${buyerAuth.token}`)
      .send({});
    assert.equal(orderRes.status, 201, JSON.stringify(orderRes.body));
    assert.equal(orderRes.body.data.order.itemPrice, 16800);
  });

  it('covers TWO_WHEELER eligibility/mismatch, seller READY_FOR_PICKUP & assign 403 block, timeout failover, simultaneous race, and wrong Delivery OTP guard', async () => {
    const { sellerToken, sellerUser, listing: heavyListing } = await createApprovedSellerAndHeavyListing();
    const { adminToken } = await setupAdminAndSuperAdmin();
    const lightListing = await Listing.create({
      sellerId: sellerUser.id,
      title: 'Apple AirPods Pro 2 Sealed',
      category: 'Mobiles & Tablets',
      description: 'Compact lightweight electronics item ready for bike delivery in Indore.',
      condition: 'Like New',
      price: 12000,
      status: LISTING_STATUSES.ACTIVE,
      inventoryQuantity: 1,
      shippingWeightKg: 1,
      dimensions: { lengthCm: 15, widthCm: 12, heightCm: 8 },
      supportedDeliveryMethods: ['SWAYYSL_DELIVERY'],
      location: { state: 'Madhya Pradesh', city: 'Indore', area: 'Vijay Nagar', pincode: '452010', lat: 22.7533, lng: 75.8937 },
    });

    const buyer1 = await registerAndLoginUser({
      name: 'Race Buyer One',
      email: 'race.buyer1@swayysl.in',
      phone: '+919811110001',
    });
    const buyer2 = await registerAndLoginUser({
      name: 'Race Buyer Two',
      email: 'race.buyer2@swayysl.in',
      phone: '+919811110002',
    });

    // Simultaneous 1-qty listing Buy Now attempt -> only one succeeds
    const [buyAttempt1, buyAttempt2] = await Promise.all([
      request(app)
        .post(`/api/orders/listing/${lightListing._id}`)
        .set('Authorization', `Bearer ${buyer1.token}`)
        .send({ fullName: 'Race Buyer One', line1: '10 MG Road', city: 'Indore', state: 'MP', pincode: '452001', phone: '9811110001' }),
      request(app)
        .post(`/api/orders/listing/${lightListing._id}`)
        .set('Authorization', `Bearer ${buyer2.token}`)
        .send({ fullName: 'Race Buyer Two', line1: '20 MG Road', city: 'Indore', state: 'MP', pincode: '452001', phone: '9811110002' }),
    ]);
    const okBuy = [buyAttempt1, buyAttempt2].find((r) => r.status === 201);
    const blockedBuy = [buyAttempt1, buyAttempt2].find((r) => r.status !== 201);
    assert.ok(okBuy, 'One concurrent buyer order must succeed');
    assert.ok(blockedBuy && [400, 409].includes(blockedBuy.status), 'Competing concurrent buyer must be blocked');
    const winningBuyer = okBuy === buyAttempt1 ? buyer1 : buyer2;
    const orderId = okBuy.body.data.order._id;

    // Buyer selects SWAYYSL_DELIVERY
    await request(app)
      .patch(`/api/orders/${orderId}/delivery-method`)
      .set('Authorization', `Bearer ${winningBuyer.token}`)
      .send({ deliveryMethod: 'SWAYYSL_DELIVERY' });

    // POST /api/delivery/eligible-vehicles allows TWO_WHEELER on light item & ignores fake weight shrink on heavy item
    const [eligLight, eligHeavyFake] = await Promise.all([
      request(app)
        .post('/api/delivery/eligible-vehicles')
        .set('Authorization', `Bearer ${winningBuyer.token}`)
        .send({
          orderId,
          dropoff: { city: 'Indore', pincode: '452001', lat: 22.7196, lng: 75.8577 },
          preferredDeliveryTime: 'Evening (4:00 PM - 8:00 PM)',
        }),
      request(app)
        .post('/api/delivery/eligible-vehicles')
        .set('Authorization', `Bearer ${winningBuyer.token}`)
        .send({
          listingId: heavyListing._id,
          productWeightKg: 1, // Attempt to under-report 65kg fridge
          dropoff: { city: 'Indore', pincode: '452001', lat: 22.7196, lng: 75.8577 },
        }),
    ]);
    assert.equal(eligLight.status, 200);
    assert.ok(eligLight.body.data.eligibleVehicles.some((v) => v.vehicleType === 'TWO_WHEELER'));
    assert.equal(eligHeavyFake.status, 200);
    const heavyBikeQuote = eligHeavyFake.body.data.quotes.find((v) => v.vehicleType === 'TWO_WHEELER');
    assert.equal(heavyBikeQuote.eligible, false, 'Backend must ignore client weight shrink attempt on heavy listing');

    // Register 2 TWO_WHEELER riders & 1 MINI_PICKUP rider; approve and bring online
    const [bikeR1, bikeR2, pickupR] = await Promise.all([
      registerAndLoginUser({ name: 'Bike One', email: 'bike1@swayysl.in', phone: '+919811110011' }),
      registerAndLoginUser({ name: 'Bike Two', email: 'bike2@swayysl.in', phone: '+919811110012' }),
      registerAndLoginUser({ name: 'Pickup Only', email: 'pickup1@swayysl.in', phone: '+919811110013' }),
    ]);
    const [regB1, regB2, regP1] = await Promise.all([
      request(app).post('/api/delivery/rider/register').set('Authorization', `Bearer ${bikeR1.token}`).send({
        fullName: 'Bike One', phone: '9811110011', city: 'Indore', serviceZones: ['Indore'], vehicleType: 'TWO_WHEELER', registrationNumber: 'MP09BK1001', maxWeightKg: 25, lat: 22.752, lng: 75.893,
      }),
      request(app).post('/api/delivery/rider/register').set('Authorization', `Bearer ${bikeR2.token}`).send({
        fullName: 'Bike Two', phone: '9811110012', city: 'Indore', serviceZones: ['Indore'], vehicleType: 'TWO_WHEELER', registrationNumber: 'MP09BK1002', maxWeightKg: 25, lat: 22.742, lng: 75.88,
      }),
      request(app).post('/api/delivery/rider/register').set('Authorization', `Bearer ${pickupR.token}`).send({
        fullName: 'Pickup Only', phone: '9811110013', city: 'Indore', serviceZones: ['Indore'], vehicleType: 'MINI_PICKUP', registrationNumber: 'MP09PK1003', maxWeightKg: 800, lat: 22.753, lng: 75.8935,
      }),
    ]);
    await Promise.all([
      request(app).patch(`/api/admin/riders/${regB1.body.data.rider._id}/verify`).set('Authorization', `Bearer ${adminToken}`).send({ decision: 'APPROVED' }),
      request(app).patch(`/api/admin/riders/${regB2.body.data.rider._id}/verify`).set('Authorization', `Bearer ${adminToken}`).send({ decision: 'APPROVED' }),
      request(app).patch(`/api/admin/riders/${regP1.body.data.rider._id}/verify`).set('Authorization', `Bearer ${adminToken}`).send({ decision: 'APPROVED' }),
    ]);
    await Promise.all([
      request(app).patch('/api/delivery/rider/availability').set('Authorization', `Bearer ${bikeR1.token}`).send({ isOnline: true, lat: 22.752, lng: 75.893 }),
      request(app).patch('/api/delivery/rider/availability').set('Authorization', `Bearer ${bikeR2.token}`).send({ isOnline: true, lat: 22.742, lng: 75.88 }),
      request(app).patch('/api/delivery/rider/availability').set('Authorization', `Bearer ${pickupR.token}`).send({ isOnline: true, lat: 22.753, lng: 75.8935 }),
    ]);

    // Simultaneous duplicate POST /api/delivery/book on the same order -> DB index prevents duplicate booking!
    const bookPayload = {
      orderId,
      vehicleType: 'TWO_WHEELER',
      preferredDeliveryTime: 'Evening (4:00 PM - 8:00 PM)',
      specialHandlingInstructions: 'Fragile earbuds box',
      dropoff: { fullName: 'Race Buyer', phone: '9811110001', addressLine: '10 MG Road', city: 'Indore', pincode: '452001', lat: 22.7196, lng: 75.8577 },
    };
    const [bookTry1, bookTry2] = await Promise.all([
      request(app).post('/api/delivery/book').set('Authorization', `Bearer ${winningBuyer.token}`).send(bookPayload),
      request(app).post('/api/delivery/book').set('Authorization', `Bearer ${winningBuyer.token}`).send(bookPayload),
    ]);
    const createdBook = [bookTry1, bookTry2].find((r) => r.status === 201);
    const conflictBook = [bookTry1, bookTry2].find((r) => r.status === 409);
    assert.ok(createdBook, 'First booking succeeds');
    assert.ok(conflictBook, 'Simultaneous duplicate booking without idempotencyKey blocked with 409');
    const deliveryId = createdBook.body.data.delivery._id;

    // Verify Razorpay payment -> Bike One (nearest TWO_WHEELER) is offered, Pickup Only is excluded despite being closer!
    const prevKey = env.razorpayKeyId;
    const prevSecret = env.razorpayKeySecret;
    const prevFetch = globalThis.fetch;
    env.razorpayKeyId = 'rzp_test_bike';
    env.razorpayKeySecret = 'rzp_secret_bike';
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ id: 'order_rzp_bike_1', status: 'created' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    try {
      await request(app).post(`/api/delivery/${deliveryId}/payment/initiate`).set('Authorization', `Bearer ${winningBuyer.token}`).send({});
      const sig = crypto.createHmac('sha256', env.razorpayKeySecret).update('order_rzp_bike_1|pay_rzp_bike_1').digest('hex');
      const vRes = await request(app).post(`/api/delivery/${deliveryId}/payment/verify`).set('Authorization', `Bearer ${winningBuyer.token}`).send({
        razorpayOrderId: 'order_rzp_bike_1',
        razorpayPaymentId: 'pay_rzp_bike_1',
        razorpaySignature: sig,
      });
      assert.equal(vRes.status, 200);
      assert.equal(vRes.body.data.delivery.status, DELIVERY_STATUSES.DELIVERY_REQUESTED);
      assert.equal(vRes.body.data.delivery.riderId, null);
    } finally {
      env.razorpayKeyId = prevKey;
      env.razorpayKeySecret = prevSecret;
      globalThis.fetch = prevFetch;
    }

    // Seller must accept before assigning; Buyer gets 403 on assign; Admin rejects vehicle mismatch regP1
    const buyerAssign403 = await request(app)
      .post(`/api/delivery/${deliveryId}/assign`)
      .set('Authorization', `Bearer ${winningBuyer.token}`)
      .send({ riderId: regB1.body.data.rider._id });
    assert.equal(buyerAssign403.status, 403);

    const assignBeforeAccept409 = await request(app)
      .post(`/api/delivery/${deliveryId}/assign`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: regB1.body.data.rider._id });
    assert.equal(assignBeforeAccept409.status, 409);

    await request(app)
      .post(`/api/delivery/${deliveryId}/seller-accept`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({});

    const sellerMismatch = await request(app)
      .post(`/api/delivery/${deliveryId}/assign`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: regP1.body.data.rider._id });
    assert.equal(sellerMismatch.status, 400);

    const sellerAssignOk = await request(app)
      .post(`/api/delivery/${deliveryId}/assign`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: regB1.body.data.rider._id });
    assert.equal(sellerAssignOk.status, 200);
    assert.equal(sellerAssignOk.body.data.delivery.riderUserId.toString(), bikeR1.user.id);

    // Unauthorized rider cannot reject another rider's request (403)
    const unauthReject = await request(app)
      .post(`/api/delivery/${deliveryId}/reject`)
      .set('Authorization', `Bearer ${bikeR2.token}`)
      .send({ reason: 'Not mine' });
    assert.equal(unauthReject.status, 403);

    // Bike One rejects -> stays ASSIGNMENT_REJECTED for Seller manual reassignment (no auto-dispatch)
    await request(app)
      .post(`/api/delivery/${deliveryId}/reject`)
      .set('Authorization', `Bearer ${bikeR1.token}`)
      .send({ reason: 'Engine trouble' });
    const afterReject = await Delivery.findById(deliveryId);
    assert.equal(afterReject.status, DELIVERY_STATUSES.ASSIGNMENT_REJECTED);

    const sellerReassignOk = await request(app)
      .post(`/api/delivery/${deliveryId}/assign`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: regB2.body.data.rider._id });
    assert.equal(sellerReassignOk.status, 200);

    // Bike Two accepts -> Seller marks READY_FOR_PICKUP -> Pickup OTP -> Wrong Delivery OTP blocked (400) -> Correct OTP completes!
    const accRes = await request(app).post(`/api/delivery/${deliveryId}/accept`).set('Authorization', `Bearer ${bikeR2.token}`).send({});
    assert.equal(accRes.status, 200);
    assert.ok(accRes.body.data.delivery.assignedAt);
    assert.equal(accRes.body.data.delivery.assignedVehicle.registrationNumber, 'MP09BK1002');

    const readyRes = await request(app)
      .post(`/api/delivery/${deliveryId}/ready-for-pickup`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ note: 'Packed securely' });
    assert.equal(readyRes.status, 200);
    assert.ok(readyRes.body.data.delivery.sellerReadyAt);
    const orderAfterReady = await Order.findById(orderId);
    assert.equal(orderAfterReady.status, ORDER_STATUSES.READY_FOR_PICKUP);

    const sellerQueue = await request(app).get('/api/delivery/seller/orders').set('Authorization', `Bearer ${sellerToken}`);
    const sellerCard = sellerQueue.body.data.deliveries.find((d) => d._id === deliveryId);
    assert.ok(sellerCard.pickupOtp);

    const pickupRes = await request(app)
      .post(`/api/delivery/${deliveryId}/pickup`)
      .set('Authorization', `Bearer ${bikeR2.token}`)
      .send({ otp: sellerCard.pickupOtp });
    assert.equal(pickupRes.status, 200);

    // Wrong Delivery OTP must NOT mark DELIVERED or SOLD
    const wrongDelOtp = await request(app)
      .post(`/api/delivery/${deliveryId}/verify-otp`)
      .set('Authorization', `Bearer ${bikeR2.token}`)
      .send({ otp: '999999' });
    assert.equal(wrongDelOtp.status, 400);
    assert.equal((await Order.findById(orderId)).status, ORDER_STATUSES.SHIPPED);
    assert.notEqual((await Listing.findById(lightListing._id)).status, LISTING_STATUSES.SOLD);

    const buyerView = await request(app).get(`/api/delivery/${deliveryId}`).set('Authorization', `Bearer ${winningBuyer.token}`);
    const validDelOtp = await request(app)
      .post(`/api/delivery/${deliveryId}/verify-otp`)
      .set('Authorization', `Bearer ${bikeR2.token}`)
      .send({ otp: buyerView.body.data.delivery.deliveryOtp });
    assert.equal(validDelOtp.status, 200);
    assert.equal(validDelOtp.body.data.delivery.status, DELIVERY_STATUSES.DELIVERED);
    assert.equal((await Order.findById(orderId)).status, ORDER_STATUSES.DELIVERED);
    assert.equal((await Listing.findById(lightListing._id)).status, LISTING_STATUSES.SOLD);
  });

  // @desc    Verify Bicycle/Bike/Scooter/E-Rickshaw/Mini Truck primary options, vehicle mismatch proposal+approval & concurrent rider lock
  // @layer   Integration Test
  // @access  Test Suite
  // Ye test customer vehicle selection (Bicycle..Mini Truck), seller vehicle mismatch proposal aur duplicate rider assignment 409 lock verify karta hai.
  it('supports primary 5 vehicle tiers, alternative vehicle proposal + customer approval, seller rejection with reason, and atomic rider lock', async () => {
    const { sellerUser, sellerToken } = await createApprovedSellerAndHeavyListing();
    const { adminToken, superToken } = await setupAdminAndSuperAdmin();
    await request(app)
      .put('/api/super-admin/delivery-pricing')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ allowCodDelivery: true });

    const item1 = await Listing.create({
      sellerId: sellerUser.id,
      title: 'Keychron Mechanical Keyboard',
      category: 'Electronics',
      description: 'Wireless mechanical keyboard in compact box',
      condition: 'Like New',
      price: 5500,
      status: 'ACTIVE',
      shippingWeightKg: 2,
      dimensions: { lengthCm: 34, widthCm: 16, heightCm: 6 },
      location: { city: 'Indore', state: 'MP', pincode: '452001', lat: 22.753, lng: 75.893 },
    });
    const item2 = await Listing.create({
      sellerId: sellerUser.id,
      title: 'Logitech MX Master Mouse',
      category: 'Electronics',
      description: 'Ergonomic wireless mouse in original box',
      condition: 'Like New',
      price: 4500,
      status: 'ACTIVE',
      shippingWeightKg: 1,
      dimensions: { lengthCm: 18, widthCm: 12, heightCm: 8 },
      location: { city: 'Indore', state: 'MP', pincode: '452001', lat: 22.753, lng: 75.893 },
    });

    const vehRes = await request(app).get('/api/delivery/vehicles');
    assert.equal(vehRes.status, 200);
    const vehicleTypes = vehRes.body.data.vehicles.map((v) => v.type);
    for (const reqType of ['BICYCLE', 'BIKE', 'SCOOTER', 'E_RICKSHAW', 'MINI_TRUCK']) {
      assert.ok(vehicleTypes.includes(reqType), `Expected primary vehicle category ${reqType}`);
    }

    const [b1, b2] = await Promise.all([
      registerAndLoginUser({ name: 'Prop Buyer One', email: 'prop1@swayysl.in', phone: '+919822220001' }),
      registerAndLoginUser({ name: 'Prop Buyer Two', email: 'prop2@swayysl.in', phone: '+919822220002' }),
    ]);

    const [o1Res, o2Res] = await Promise.all([
      request(app)
        .post(`/api/orders/listing/${item1._id}`)
        .set('Authorization', `Bearer ${b1.token}`)
        .send({ fullName: 'Prop One', line1: '11 Palasia', city: 'Indore', state: 'MP', pincode: '452001', phone: '9822220001' }),
      request(app)
        .post(`/api/orders/listing/${item2._id}`)
        .set('Authorization', `Bearer ${b2.token}`)
        .send({ fullName: 'Prop Two', line1: '22 Palasia', city: 'Indore', state: 'MP', pincode: '452001', phone: '9822220002' }),
    ]);
    const o1Id = o1Res.body.data.order._id;
    const o2Id = o2Res.body.data.order._id;

    // Register & approve ONE Scooter rider (no Bicycle riders available -> triggers compatible mismatch flow)
    const scootUser = await registerAndLoginUser({
      name: 'Rohit Scooter Rider',
      email: 'rohit.scooter@swayysl.in',
      phone: '+919822220099',
    });
    const regScoot = await request(app)
      .post('/api/delivery/rider/register')
      .set('Authorization', `Bearer ${scootUser.token}`)
      .send({
        fullName: 'Rohit Scooter Rider',
        phone: '9822220099',
        city: 'Indore',
        serviceZones: ['Indore'],
        vehicleType: 'SCOOTER',
        vehicleModel: 'Ather 450X',
        registrationNumber: 'MP09SC4500',
        maxWeightKg: 28,
        lat: 22.751,
        lng: 75.891,
      });
    await request(app)
      .patch(`/api/admin/riders/${regScoot.body.data.rider._id}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVED' });
    await request(app)
      .patch('/api/delivery/rider/availability')
      .set('Authorization', `Bearer ${scootUser.token}`)
      .send({ isOnline: true, lat: 22.751, lng: 75.891 });

    // Buyer 1 requests BICYCLE COD_DELIVERY -> Seller sees 0 bicycle riders & Scooter alternative -> Proposes SCOOTER -> Buyer approves -> Seller assigns Scooter rider
    const bookBicycle = await request(app)
      .post('/api/delivery/book')
      .set('Authorization', `Bearer ${b1.token}`)
      .send({
        orderId: o1Id,
        vehicleType: 'BICYCLE',
        paymentMethod: 'COD_DELIVERY',
        dropoff: { fullName: 'Prop One', phone: '9822220001', addressLine: '11 Palasia Rd', city: 'Indore', pincode: '452001', lat: 22.7196, lng: 75.8577 },
      });
    assert.equal(bookBicycle.status, 201);
    const d1Id = bookBicycle.body.data.delivery._id;

    await request(app).post(`/api/delivery/${d1Id}/seller-accept`).set('Authorization', `Bearer ${sellerToken}`).send({});

    const eligCheck = await request(app)
      .get(`/api/delivery/${d1Id}/eligible-riders`)
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(eligCheck.body.data.eligibleRiders.length, 0);
    assert.ok(eligCheck.body.data.compatibleAlternativeVehicles.some((a) => a.vehicleType === 'SCOOTER'));

    const proposeRes = await request(app)
      .post(`/api/delivery/${d1Id}/propose-vehicle`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ alternativeVehicleType: 'SCOOTER', note: 'Bicycle rider offline, Scooter available nearby' });
    assert.equal(proposeRes.status, 200);
    assert.equal(proposeRes.body.data.delivery.status, DELIVERY_STATUSES.AWAITING_CUSTOMER_APPROVAL);

    // Seller cannot assign until customer approves proposed alternative vehicle
    const blockedBeforeApprove = await request(app)
      .post(`/api/delivery/${d1Id}/assign`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: regScoot.body.data.rider._id });
    assert.equal(blockedBeforeApprove.status, 409);

    const approveAlt = await request(app)
      .post(`/api/delivery/${d1Id}/approve-vehicle`)
      .set('Authorization', `Bearer ${b1.token}`)
      .send({ approved: true });
    assert.equal(approveAlt.status, 200);
    assert.equal(approveAlt.body.data.delivery.approvedVehicle, 'SCOOTER');

    // Buyer 2 creates SCOOTER booking and competes for the exact same single Scooter rider -> only one succeeds (409)
    const bookScoot2 = await request(app)
      .post('/api/delivery/book')
      .set('Authorization', `Bearer ${b2.token}`)
      .send({
        orderId: o2Id,
        vehicleType: 'SCOOTER',
        paymentMethod: 'COD_DELIVERY',
        dropoff: { fullName: 'Prop Two', phone: '9822220002', addressLine: '22 Palasia Rd', city: 'Indore', pincode: '452001', lat: 22.7196, lng: 75.8577 },
      });
    const d2Id = bookScoot2.body.data.delivery._id;
    await request(app).post(`/api/delivery/${d2Id}/seller-accept`).set('Authorization', `Bearer ${sellerToken}`).send({});

    const [aTry1, aTry2] = await Promise.all([
      request(app).post(`/api/delivery/${d1Id}/assign`).set('Authorization', `Bearer ${sellerToken}`).send({ riderId: regScoot.body.data.rider._id }),
      request(app).post(`/api/delivery/${d2Id}/assign`).set('Authorization', `Bearer ${sellerToken}`).send({ riderId: regScoot.body.data.rider._id }),
    ]);
    assert.ok([aTry1.status, aTry2.status].includes(200));
    assert.ok([aTry1.status, aTry2.status].includes(409));

    // Seller rejection requires mandatory reason on a DELIVERY_REQUESTED booking -> blank 400, valid reason moves SELLER_REJECTED
    const item3 = await Listing.create({
      sellerId: sellerUser.id,
      title: 'Apple Magic Trackpad',
      category: 'Electronics',
      description: 'Compact trackpad in box',
      condition: 'Good',
      price: 3500,
      status: 'ACTIVE',
      shippingWeightKg: 1,
      dimensions: { lengthCm: 20, widthCm: 15, heightCm: 5 },
      location: { city: 'Indore', state: 'MP', pincode: '452001', lat: 22.753, lng: 75.893 },
    });
    const o3Res = await request(app)
      .post(`/api/orders/listing/${item3._id}`)
      .set('Authorization', `Bearer ${b1.token}`)
      .send({ fullName: 'Prop One', line1: '11 Palasia', city: 'Indore', state: 'MP', pincode: '452001', phone: '9822220001' });
    const book3Res = await request(app)
      .post('/api/delivery/book')
      .set('Authorization', `Bearer ${b1.token}`)
      .send({
        orderId: o3Res.body.data.order._id,
        vehicleType: 'BIKE',
        paymentMethod: 'COD_DELIVERY',
        dropoff: { fullName: 'Prop One', phone: '9822220001', addressLine: '11 Palasia Rd', city: 'Indore', pincode: '452001', lat: 22.7196, lng: 75.8577 },
      });
    assert.equal(book3Res.status, 201);
    const d3Id = book3Res.body.data.delivery._id;

    const rejectMissingReason = await request(app)
      .post(`/api/delivery/${d3Id}/seller-reject`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ reason: '' });
    assert.equal(rejectMissingReason.status, 400);

    const rejectValidRes = await request(app)
      .post(`/api/delivery/${d3Id}/seller-reject`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ reason: 'Item temporarily out for local exhibition pickup' });
    assert.equal(rejectValidRes.status, 200);
    assert.equal(rejectValidRes.body.data.delivery.status, DELIVERY_STATUSES.SELLER_REJECTED);

    // Buyer delivery & delivery-request list endpoints and API catalog registration must never return 404
    const [myBookingsRes, myReqRes, catalogRes] = await Promise.all([
      request(app).get('/api/delivery/my-bookings').set('Authorization', `Bearer ${b1.token}`),
      request(app).get('/api/delivery-requests/my').set('Authorization', `Bearer ${b1.token}`),
      request(app).get('/api/catalog'),
    ]);
    assert.equal(myBookingsRes.status, 200);
    assert.ok(Array.isArray(myBookingsRes.body.data.deliveries));
    assert.ok(myBookingsRes.body.data.deliveries.length >= 1);

    assert.equal(myReqRes.status, 200);
    assert.ok(Array.isArray(myReqRes.body.data.deliveryRequests));

    assert.equal(catalogRes.status, 200);
    const catalogMods = catalogRes.body.modules || [];
    assert.equal(
      catalogMods.find((m) => m.prefix === '/api/delivery')?.module,
      'delivery.routes.js'
    );
    assert.equal(
      catalogMods.find((m) => m.prefix === '/api/delivery-requests')?.module,
      'deliveryRequest.routes.js'
    );
  });
});


describe('Delivery Endpoints Auth & Ownership Verification', () => {
  it('enforces 401/403 panel & role security and strict buyer ownership isolation on my-bookings and delivery-requests/my', async () => {
    const { sellerToken, listing } = await createApprovedSellerAndHeavyListing();
    const { adminToken } = await setupAdminAndSuperAdmin();
    const buyerA = await registerAndLoginUser({
      name: 'Buyer Alpha',
      email: 'alpha.buyer@swayysl.in',
      phone: '+919826100001',
    });
    const buyerB = await registerAndLoginUser({
      name: 'Buyer Beta',
      email: 'beta.buyer@swayysl.in',
      phone: '+919826100002',
    });

    // Unauthenticated callers must get 401 on both protected delivery list endpoints
    const [unauthBookings, unauthRequests] = await Promise.all([
      request(app).get('/api/delivery/my-bookings'),
      request(app).get('/api/delivery-requests/my'),
    ]);
    assert.equal(unauthBookings.status, 401);
    assert.equal(unauthRequests.status, 401);

    // Seller panel mode and pure Admin role must get 403
    const [sellerBookings, sellerRequests, adminBookings, adminRequests] = await Promise.all([
      request(app).get('/api/delivery/my-bookings').set('Authorization', `Bearer ${sellerToken}`),
      request(app).get('/api/delivery-requests/my').set('Authorization', `Bearer ${sellerToken}`),
      request(app).get('/api/delivery/my-bookings').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/delivery-requests/my').set('Authorization', `Bearer ${adminToken}`),
    ]);
    assert.equal(sellerBookings.status, 403);
    assert.equal(sellerRequests.status, 403);
    assert.equal(adminBookings.status, 403);
    assert.equal(adminRequests.status, 403);

    const listingForReq = await Listing.create({
      sellerId: listing.sellerId,
      title: 'Portable Induction Cooktop',
      category: 'Home Appliances',
      description: 'Compact 2000W induction stove for kitchen.',
      condition: 'Good',
      price: 2500,
      negotiable: false,
      checkoutEnabled: true,
      shippingWeightKg: 4,
      dimensions: { lengthCm: 35, widthCm: 28, heightCm: 8 },
      supportedDeliveryMethods: ['SWAYYSL_DELIVERY', 'SELLER_DELIVERY'],
      inventoryQuantity: 1,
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

    const [ordBookRes, ordReqRes] = await Promise.all([
      request(app)
        .post(`/api/orders/listing/${listing._id}`)
        .set('Authorization', `Bearer ${buyerA.token}`)
        .send({ fullName: 'Buyer Alpha', line1: '42 Palasia', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001', phone: '9826100001' }),
      request(app)
        .post(`/api/orders/listing/${listingForReq._id}`)
        .set('Authorization', `Bearer ${buyerA.token}`)
        .send({ fullName: 'Buyer Alpha', line1: '42 Palasia', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001', phone: '9826100001' }),
    ]);
    assert.equal(ordBookRes.status, 201);
    assert.equal(ordReqRes.status, 201);

    const bookOrderId = ordBookRes.body.data.order._id;
    const reqOrderId = ordReqRes.body.data.order._id;

    const methodRes = await request(app)
      .patch(`/api/orders/${bookOrderId}/delivery-method`)
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        deliveryMethod: 'SWAYYSL_DELIVERY',
        shippingAddress: {
          fullName: 'Buyer Alpha',
          line1: '42 Palasia',
          city: 'Indore',
          state: 'Madhya Pradesh',
          pincode: '452001',
          phone: '9826100001',
        },
      });
    assert.equal(methodRes.status, 200);

    const bookRes = await request(app)
      .post('/api/delivery/book')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        orderId: bookOrderId,
        vehicleType: 'MINI_PICKUP',
        paymentMethod: 'RAZORPAY',
        dropoff: {
          fullName: 'Buyer Alpha',
          phone: '9826100001',
          addressLine: '42 Palasia',
          city: 'Indore',
          state: 'Madhya Pradesh',
          pincode: '452001',
          lat: 22.7196,
          lng: 75.8577,
        },
      });
    assert.equal(bookRes.status, 201);

    const drRes = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        orderId: reqOrderId,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'E_RICKSHAW',
        deliveryAddress: {
          fullName: 'Buyer Alpha',
          phone: '9826100001',
          addressLine: '42 Palasia',
          city: 'Indore',
          state: 'Madhya Pradesh',
          postalCode: '452001',
        },
      });
    assert.equal(drRes.status, 201);
    assert.equal(drRes.body.data.deliveryRequest.vehicleCategory, 'E_RICKSHAW');
    assert.equal(drRes.body.data.deliveryRequest.vehicleType, 'E_RICKSHAW');

    const [aBookings, aRequests, bBookings, bRequests] = await Promise.all([
      request(app).get('/api/delivery/my-bookings').set('Authorization', `Bearer ${buyerA.token}`),
      request(app).get('/api/delivery-requests/my').set('Authorization', `Bearer ${buyerA.token}`),
      request(app).get('/api/delivery/my-bookings').set('Authorization', `Bearer ${buyerB.token}`),
      request(app).get('/api/delivery-requests/my').set('Authorization', `Bearer ${buyerB.token}`),
    ]);

    assert.equal(aBookings.status, 200);
    assert.equal(aBookings.body.data.deliveries.length, 1);
    assert.equal(aBookings.body.data.deliveries[0]._id, bookRes.body.data.delivery._id);

    assert.equal(aRequests.status, 200);
    assert.equal(aRequests.body.data.deliveryRequests.length, 2);
    assert.ok(
      aRequests.body.data.deliveryRequests.some((r) => r._id === drRes.body.data.deliveryRequest._id)
    );
    assert.ok(
      aRequests.body.data.deliveryRequests.every(
        (r) => String(r.buyerId?._id || r.buyerId) === String(buyerA.user.id)
      )
    );

    // Other authenticated buyer must only see their own records (empty)
    assert.equal(bBookings.status, 200);
    assert.equal(bBookings.body.data.deliveries.length, 0);
    assert.equal(bRequests.status, 200);
    assert.equal(bRequests.body.data.deliveryRequests.length, 0);

    // Suspended buyer account receives 403
    await User.updateOne({ _id: buyerA.user.id }, { $set: { isActive: false } });
    const [suspendedBookings, suspendedRequests] = await Promise.all([
      request(app).get('/api/delivery/my-bookings').set('Authorization', `Bearer ${buyerA.token}`),
      request(app).get('/api/delivery-requests/my').set('Authorization', `Bearer ${buyerA.token}`),
    ]);
    assert.equal(suspendedBookings.status, 403);
    assert.equal(suspendedRequests.status, 403);
  });
});
