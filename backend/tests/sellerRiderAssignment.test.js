import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import request from 'supertest';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_seller_rider_suite';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_for_seller_rider_suite';
process.env.RAZORPAY_VERIFY_FETCH = 'false';

const { default: app } = await import('../src/app.js');
const { User, USER_ROLES, SELLER_STATUSES } = await import('../src/models/User.js');
const { Seller, SELLER_APPROVAL_STATUSES } = await import('../src/models/Seller.js');
const { AdminRole } = await import('../src/models/AdminRole.js');
const { Listing, LISTING_STATUSES } = await import('../src/models/Listing.js');
const { Order, ORDER_STATUSES } = await import('../src/models/Order.js');
const { Delivery, DELIVERY_STATUSES } = await import('../src/models/Delivery.js');
const { DeliveryAssignment, DELIVERY_ASSIGNMENT_STATUSES } = await import('../src/models/DeliveryAssignment.js');
const { DeliveryRequest, DELIVERY_REQUEST_STATUSES } = await import('../src/models/DeliveryRequest.js');
const { DeliveryBoy, RIDER_VERIFICATION_STATUSES } = await import('../src/models/DeliveryBoy.js');
const { DeliveryPricing } = await import('../src/models/DeliveryPricing.js');
const { Notification } = await import('../src/models/Notification.js');
const { resetSeedCache } = await import('../src/config/seedDefaults.js');
const { seedDevDeliveryBoys } = await import('../src/scripts/seedDevDeliveryBoys.js');

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27115;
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
    tempDbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'swayysl-seller-rider-test-'));
    mongodProcess = await startLocalMongod(tempDbPath, TEST_PORT);
    uri = `mongodb://127.0.0.1:${TEST_PORT}/swayysl_seller_rider_test`;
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

async function registerUser({ name, email, phone }) {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    phone,
    password: 'Password123',
    location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { token: res.body.data.accessToken, user: res.body.data.user };
}

async function createSellerWithListing({ name, email, phone, title, price, category = 'Electronics', weightKg = 2 }) {
  const auth = await registerUser({ name, email, phone });
  await User.updateOne(
    { _id: auth.user.id },
    {
      $addToSet: { roles: USER_ROLES.SELLER },
      $set: { activeRole: USER_ROLES.SELLER, sellerStatus: SELLER_STATUSES.APPROVED },
    }
  );
  await Seller.create({
    userId: auth.user.id,
    displayName: name,
    businessName: `${name} Store`,
    city: 'Indore',
    state: 'Madhya Pradesh',
    pincode: '452001',
    approvalStatus: SELLER_APPROVAL_STATUSES.APPROVED,
    isActive: true,
    verifiedBadge: true,
  });

  const login = await request(app).post('/api/auth/login').send({ email, password: 'Password123' });
  const sw = await request(app)
    .post('/api/users/switch-role')
    .set('Authorization', `Bearer ${login.body.data.accessToken}`)
    .send({ activeRole: USER_ROLES.SELLER });
  assert.equal(sw.status, 200);

  const listing = await Listing.create({
    sellerId: auth.user.id,
    title,
    category,
    description: `${title} verified clean marketplace listing in Indore.`,
    condition: 'Like New',
    price,
    negotiable: true,
    priceType: 'Negotiable',
    checkoutEnabled: true,
    shippingWeightKg: weightKg,
    dimensions: { lengthCm: 35, widthCm: 25, heightCm: 15 },
    supportedDeliveryMethods: ['SWAYYSL_DELIVERY', 'SELLER_DELIVERY', 'SELF_PICKUP'],
    inventoryQuantity: 1,
    location: {
      state: 'Madhya Pradesh',
      city: 'Indore',
      area: 'Palasia',
      pincode: '452001',
      lat: 22.7196,
      lng: 75.8577,
    },
    status: LISTING_STATUSES.ACTIVE,
  });

  return { sellerToken: sw.body.data.accessToken, sellerUser: auth.user, listing };
}

async function setupAdmin() {
  const superAdmin = await User.create({
    name: 'Super Governor',
    email: 'super.assign@swayysl.in',
    password: 'Password123',
    role: USER_ROLES.SUPER_ADMIN,
    roles: [USER_ROLES.SUPER_ADMIN],
    activeRole: USER_ROLES.SUPER_ADMIN,
  });
  const adminUser = await User.create({
    name: 'Delivery Admin',
    email: 'admin.assign@swayysl.in',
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
  const login = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin.assign@swayysl.in', password: 'Password123' });
  assert.equal(login.status, 200);
  return { adminToken: login.body.data.accessToken };
}

async function registerApproveAndSetRiderOnline(adminToken, spec, { online = true, approve = true } = {}) {
  const applyRes = await request(app)
    .post('/api/delivery/rider/apply')
    .send({
      fullName: spec.fullName,
      email: spec.email,
      phone: spec.phone,
      password: 'RiderPass123',
      city: 'Indore',
      serviceZones: ['Indore'],
      vehicleType: spec.vehicleType,
      vehicleModel: spec.vehicleModel,
      registrationNumber: spec.registrationNumber,
      maxWeightKg: spec.maxWeightKg,
      documentType: 'DRIVING_LICENSE',
      documentNumber: spec.documentNumber,
      lat: spec.lat,
      lng: spec.lng,
    });
  assert.equal(applyRes.status, 201);
  const riderId = applyRes.body.data.application._id;

  // Before admin approval, applicant cannot log in as rider
  const blockedLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: spec.email, password: 'RiderPass123' });
  assert.notEqual(blockedLogin.status, 200);

  if (!approve) {
    return { riderId, token: null, user: null };
  }

  const verifyRes = await request(app)
    .patch(`/api/admin/riders/${riderId}/verify`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ decision: 'APPROVED' });
  assert.equal(verifyRes.status, 200);

  const loginRes = await request(app)
    .post('/api/auth/login')
    .send({ email: spec.email, password: 'RiderPass123' });
  assert.equal(loginRes.status, 200);
  assert.ok(loginRes.body.data.user.roles.includes(USER_ROLES.BUYER));
  assert.ok(loginRes.body.data.user.roles.includes(USER_ROLES.RIDER));

  const switchRes = await request(app)
    .post('/api/users/switch-role')
    .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
    .send({ activeRole: USER_ROLES.RIDER });
  assert.equal(switchRes.status, 200);
  const riderToken = switchRes.body.data.accessToken;

  await request(app)
    .patch('/api/delivery/rider/availability')
    .set('Authorization', `Bearer ${riderToken}`)
    .send({ isOnline: online, lat: spec.lat, lng: spec.lng });

  return {
    riderId,
    token: riderToken,
    user: loginRes.body.data.user,
  };
}

describe('SWAYYSL Seller-Controlled Manual Delivery Boy Assignment System', () => {
  it('verifies dev-only 5-rider seed script (blocked in production) and supports multi-vehicle registration & admin approval', async () => {
    // 1. Seed script refuses production mode
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    await assert.rejects(
      () => seedDevDeliveryBoys({ password: 'DevSeedPassword123' }),
      /NODE_ENV=production/
    );
    process.env.NODE_ENV = prevNodeEnv;

    // 2. Seed script succeeds idempotently in non-production
    const seededFirst = await seedDevDeliveryBoys({ password: 'DevSeedPassword123' });
    const seededSecond = await seedDevDeliveryBoys({ password: 'DevSeedPassword123' });
    assert.equal(seededFirst.length, 5);
    assert.equal(seededSecond.length, 5);

    const seededTypes = seededFirst.map((s) => s.vehicleType).sort();
    assert.deepEqual(seededTypes, ['BIKE', 'CAR', 'MINI_TRUCK', 'PICKUP', 'SCOOTER']);
    assert.equal(await DeliveryBoy.countDocuments({}), 5);

    // Every seeded rider holds both BUYER and RIDER roles & APPROVED status
    const rahulUser = await User.findOne({ email: 'rahul.bike.rider@dev.swayysl.local' });
    assert.ok(rahulUser.roles.includes(USER_ROLES.BUYER));
    assert.ok(rahulUser.roles.includes(USER_ROLES.RIDER));
    assert.equal(rahulUser.riderStatus, RIDER_VERIFICATION_STATUSES.APPROVED);
  });

  it('enforces vehicle-filtered Seller manual assignment, rider rejection history, zero auto-reassignment, and full OTP lifecycle on DeliveryRequest', async () => {
    const { adminToken } = await setupAdmin();
    const { sellerToken, sellerUser, listing } = await createSellerWithListing({
      name: 'Indore Tech Seller',
      email: 'seller.manual@swayysl.in',
      phone: '+919826101010',
      title: 'Apple Watch Ultra 2',
      price: 54000,
    });
    const { sellerToken: otherSellerToken } = await createSellerWithListing({
      name: 'Other Seller',
      email: 'other.seller.manual@swayysl.in',
      phone: '+919826102020',
      title: 'Garmin Watch',
      price: 30000,
    });
    const buyer = await registerUser({
      name: 'Karan Buyer',
      email: 'karan.buyer.manual@swayysl.in',
      phone: '+919826103030',
    });

    // Register multiple riders across 5 different vehicles + pending + offline + second BIKE rider
    const rahul = await registerApproveAndSetRiderOnline(adminToken, {
      fullName: 'Rahul',
      email: 'rahul.bike.test@swayysl.in',
      phone: '+919800100001',
      vehicleType: 'BIKE',
      vehicleModel: 'Honda Shine',
      registrationNumber: 'MP09BK1001',
      maxWeightKg: 15,
      documentNumber: 'MP09DL1001',
      lat: 22.7205,
      lng: 75.8585,
    });
    const suresh = await registerApproveAndSetRiderOnline(adminToken, {
      fullName: 'Suresh',
      email: 'suresh.bike.test@swayysl.in',
      phone: '+919800100002',
      vehicleType: 'BIKE',
      vehicleModel: 'Bajaj Pulsar',
      registrationNumber: 'MP09BK1002',
      maxWeightKg: 15,
      documentNumber: 'MP09DL1002',
      lat: 22.7215,
      lng: 75.8595,
    });
    const amit = await registerApproveAndSetRiderOnline(adminToken, {
      fullName: 'Amit',
      email: 'amit.scooter.test@swayysl.in',
      phone: '+919800100003',
      vehicleType: 'SCOOTER',
      vehicleModel: 'Honda Activa',
      registrationNumber: 'MP09SC2002',
      maxWeightKg: 28,
      documentNumber: 'MP09DL2002',
      lat: 22.721,
      lng: 75.859,
    });
    const vijay = await registerApproveAndSetRiderOnline(adminToken, {
      fullName: 'Vijay',
      email: 'vijay.car.test@swayysl.in',
      phone: '+919800100004',
      vehicleType: 'CAR',
      vehicleModel: 'Maruti Swift',
      registrationNumber: 'MP09CR3003',
      maxWeightKg: 120,
      documentNumber: 'MP09DL3003',
      lat: 22.722,
      lng: 75.86,
    });
    const mohan = await registerApproveAndSetRiderOnline(adminToken, {
      fullName: 'Mohan',
      email: 'mohan.pickup.test@swayysl.in',
      phone: '+919800100005',
      vehicleType: 'PICKUP',
      vehicleModel: 'Mahindra Pickup',
      registrationNumber: 'MP09PK4004',
      maxWeightKg: 650,
      documentNumber: 'MP09DL4004',
      lat: 22.723,
      lng: 75.861,
    });
    const rohit = await registerApproveAndSetRiderOnline(adminToken, {
      fullName: 'Rohit',
      email: 'rohit.truck.test@swayysl.in',
      phone: '+919800100006',
      vehicleType: 'MINI_TRUCK',
      vehicleModel: 'Tata Ace',
      registrationNumber: 'MP09MT5005',
      maxWeightKg: 900,
      documentNumber: 'MP09DL5005',
      lat: 22.724,
      lng: 75.862,
    });
    const pendingBike = await registerApproveAndSetRiderOnline(
      adminToken,
      {
        fullName: 'Pending Bike Rider',
        email: 'pending.bike.test@swayysl.in',
        phone: '+919800100007',
        vehicleType: 'BIKE',
        vehicleModel: 'TVS Sport',
        registrationNumber: 'MP09BK9991',
        maxWeightKg: 15,
        documentNumber: 'MP09DL9991',
        lat: 22.7202,
        lng: 75.858,
      },
      { approve: false }
    );
    const offlineBike = await registerApproveAndSetRiderOnline(
      adminToken,
      {
        fullName: 'Offline Bike Rider',
        email: 'offline.bike.test@swayysl.in',
        phone: '+919800100008',
        vehicleType: 'BIKE',
        vehicleModel: 'Hero Splendor',
        registrationNumber: 'MP09BK9992',
        maxWeightKg: 15,
        documentNumber: 'MP09DL9992',
        lat: 22.7202,
        lng: 75.858,
      },
      { online: false, approve: true }
    );

    // 1. Verify customer vehicle eligibility exposes BIKE, SCOOTER, CAR, PICKUP, MINI_TRUCK
    const vehRes = await request(app)
      .post('/api/delivery/eligible-vehicles')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        listingId: listing._id.toString(),
        pickup: { city: 'Indore', lat: 22.7196, lng: 75.8577 },
        dropoff: { city: 'Indore', addressLine: '14 Vijay Nagar', lat: 22.7533, lng: 75.8937 },
      });
    assert.equal(vehRes.status, 200);
    const eligibleVehicleTypes = vehRes.body.data.quotes.filter((q) => q.eligible).map((q) => q.vehicleType);
    for (const v of ['BIKE', 'SCOOTER', 'CAR', 'PICKUP', 'MINI_TRUCK']) {
      assert.ok(eligibleVehicleTypes.includes(v), `Expected ${v} to be eligible`);
    }

    // 2. Customer orders and creates SELLER_DELIVERY request choosing BIKE
    const ptb = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: listing._id.toString() });
    assert.equal(ptb.status, 201);
    const orderId = ptb.body.data.order._id;

    const reqCreate = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'BIKE',
        deliveryAddress: {
          fullName: 'Karan Buyer',
          phone: '9826103030',
          addressLine: '210 Saket Nagar',
          city: 'Indore',
          state: 'Madhya Pradesh',
          postalCode: '452018',
        },
      });
    assert.equal(reqCreate.status, 201);
    const requestId = reqCreate.body.data.deliveryRequest._id;
    assert.equal(reqCreate.body.data.deliveryRequest.vehicleType, 'BIKE');
    assert.equal(reqCreate.body.data.deliveryRequest.assignedDeliveryPartnerId, null);

    // 3. Seller inspects eligible riders matching BIKE
    const idorEligible = await request(app)
      .get(`/api/delivery-requests/${requestId}/eligible-riders`)
      .set('Authorization', `Bearer ${otherSellerToken}`);
    assert.equal(idorEligible.status, 403);

    const eligibleRes = await request(app)
      .get(`/api/delivery-requests/${requestId}/eligible-riders`)
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(eligibleRes.status, 200);
    assert.equal(eligibleRes.body.data.targetVehicleType, 'BIKE');
    const eligibleIds = eligibleRes.body.data.eligibleRiders.map((r) => r._id);
    assert.ok(eligibleIds.includes(rahul.riderId), 'Verified online BIKE rider Rahul must be listed');
    assert.ok(eligibleIds.includes(suresh.riderId), 'Verified online BIKE rider Suresh must be listed');
    assert.ok(!eligibleIds.includes(amit.riderId), 'SCOOTER rider must NOT match customer BIKE request');
    assert.ok(!eligibleIds.includes(vijay.riderId), 'CAR rider must NOT match customer BIKE request');
    assert.ok(!eligibleIds.includes(mohan.riderId), 'PICKUP rider must NOT match customer BIKE request');
    assert.ok(!eligibleIds.includes(rohit.riderId), 'MINI_TRUCK rider must NOT match customer BIKE request');
    assert.ok(!eligibleIds.includes(pendingBike.riderId), 'Unapproved rider must NOT be listed');
    assert.ok(!eligibleIds.includes(offlineBike.riderId), 'Offline rider must NOT be listed');

    // 4. Security blocks: unauthorized seller, wrong vehicle rider, pending rider, offline rider
    const unauthAssign = await request(app)
      .post(`/api/delivery-requests/${requestId}/assign-rider`)
      .set('Authorization', `Bearer ${otherSellerToken}`)
      .send({ riderId: rahul.riderId });
    assert.equal(unauthAssign.status, 403);

    const wrongVehicleAssign = await request(app)
      .post(`/api/delivery-requests/${requestId}/assign-rider`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: vijay.riderId });
    assert.equal(wrongVehicleAssign.status, 400);

    const pendingAssign = await request(app)
      .post(`/api/delivery-requests/${requestId}/assign-rider`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: pendingBike.riderId });
    assert.equal(pendingAssign.status, 400);

    const offlineAssign = await request(app)
      .post(`/api/delivery-requests/${requestId}/assign-rider`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: offlineBike.riderId });
    assert.equal(offlineAssign.status, 409);

    // 5. Seller manually assigns Rahul (BIKE) -> Waiting for Delivery Boy Acceptance
    const assignRahul = await request(app)
      .post(`/api/delivery-requests/${requestId}/assign-rider`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: rahul.riderId, reason: 'Manual bike dispatch to Rahul' });
    assert.equal(assignRahul.status, 200);
    const deliveryId = assignRahul.body.data.delivery._id;
    assert.equal(assignRahul.body.data.delivery.status, DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED);
    assert.equal(assignRahul.body.data.deliveryRequest.deliveryStatus, DELIVERY_REQUEST_STATUSES.DELIVERY_BOY_ASSIGNED);
    assert.equal(await DeliveryAssignment.countDocuments({ deliveryId }), 1);

    // Only Rahul sees the pending invitation; Suresh & Vijay see nothing
    const [rahulDash, sureshDashBefore, vijayDash] = await Promise.all([
      request(app).get('/api/delivery/rider/profile').set('Authorization', `Bearer ${rahul.token}`),
      request(app).get('/api/delivery/rider/profile').set('Authorization', `Bearer ${suresh.token}`),
      request(app).get('/api/delivery/rider/profile').set('Authorization', `Bearer ${vijay.token}`),
    ]);
    assert.equal(rahulDash.body.data.pendingRequests.length, 1);
    assert.equal(rahulDash.body.data.pendingRequests[0]._id, deliveryId);
    assert.equal(sureshDashBefore.body.data.pendingRequests.length, 0);
    assert.equal(vijayDash.body.data.pendingRequests.length, 0);

    // 6. Rahul rejects -> Zero auto-reassignment + appears in Rahul's rejectedAssignments log
    const rahulReject = await request(app)
      .post(`/api/delivery/${deliveryId}/reject`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ reason: 'Bike chain punctured near Vijay Nagar' });
    assert.equal(rahulReject.status, 200);
    assert.equal(rahulReject.body.data.delivery.status, DELIVERY_STATUSES.ASSIGNMENT_REJECTED);
    assert.equal(rahulReject.body.data.delivery.riderId, null);

    // Verify ZERO auto-assignment to Suresh!
    const sureshDashAfterReject = await request(app)
      .get('/api/delivery/rider/profile')
      .set('Authorization', `Bearer ${suresh.token}`);
    assert.equal(sureshDashAfterReject.body.data.pendingRequests.length, 0);

    // Verify Rahul's rejectedAssignments log & availability restoration
    const rahulAfterReject = await request(app)
      .get('/api/delivery/rider/profile')
      .set('Authorization', `Bearer ${rahul.token}`);
    assert.equal(rahulAfterReject.body.data.pendingRequests.length, 0);
    assert.equal(rahulAfterReject.body.data.rider.isAvailable, true);
    assert.equal(rahulAfterReject.body.data.rejectedAssignments.length, 1);
    assert.match(rahulAfterReject.body.data.rejectedAssignments[0].rejectionReason, /chain punctured/i);

    // 7. Seller manually assigns Suresh (BIKE) -> wrong rider blocked -> Suresh accepts
    const assignSuresh = await request(app)
      .post(`/api/delivery-requests/${requestId}/assign-rider`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: suresh.riderId, reason: 'Manual reassignment to Suresh' });
    assert.equal(assignSuresh.status, 200);
    assert.equal(assignSuresh.body.data.delivery.status, DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED);

    // Ensure Rahul's rejected assignment row stayed ASSIGNMENT_REJECTED (not overwritten by reassignment!)
    const rahulStillRejected = await request(app)
      .get('/api/delivery/rider/profile')
      .set('Authorization', `Bearer ${rahul.token}`);
    assert.equal(rahulStillRejected.body.data.rejectedAssignments.length, 1);

    // Unassigned rider (Amit) cannot accept Suresh's assignment
    const amitAcceptBlocked = await request(app)
      .post(`/api/delivery/${deliveryId}/accept`)
      .set('Authorization', `Bearer ${amit.token}`);
    assert.equal(amitAcceptBlocked.status, 409);

    const sureshAccept = await request(app)
      .post(`/api/delivery/${deliveryId}/accept`)
      .set('Authorization', `Bearer ${suresh.token}`);
    assert.equal(sureshAccept.status, 200);
    assert.equal(sureshAccept.body.data.delivery.status, DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED);
    // Rider never receives plaintext pickupOtp!
    assert.equal(sureshAccept.body.data.delivery.pickupOtp, undefined);

    // Seller sees Pickup OTP
    const sellerViewAccepted = await request(app)
      .get(`/api/delivery/${deliveryId}`)
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(sellerViewAccepted.status, 200);
    const pickupOtp = sellerViewAccepted.body.data.delivery.pickupOtp;
    assert.match(pickupOtp, /^[0-9]{6}$/);

    // 8. Reached Pickup -> Wrong OTP blocked -> Confirm Pickup OTP -> Delivery OTP generated -> Transit -> Delivery OTP
    const reachedRes = await request(app)
      .post(`/api/delivery/${deliveryId}/reached-pickup`)
      .set('Authorization', `Bearer ${suresh.token}`)
      .send({ lat: 22.7196, lng: 75.8577 });
    assert.equal(reachedRes.status, 200);
    assert.equal(reachedRes.body.data.delivery.status, DELIVERY_STATUSES.PICKUP_PENDING);

    const badPickupOtp = await request(app)
      .post(`/api/delivery/${deliveryId}/pickup`)
      .set('Authorization', `Bearer ${suresh.token}`)
      .send({ otp: '000000' });
    assert.equal(badPickupOtp.status, 400);

    const pickupRes = await request(app)
      .post(`/api/delivery/${deliveryId}/pickup`)
      .set('Authorization', `Bearer ${suresh.token}`)
      .send({ otp: pickupOtp, lat: 22.7196, lng: 75.8577 });
    assert.equal(pickupRes.status, 200);
    assert.equal(pickupRes.body.data.delivery.status, DELIVERY_STATUSES.PICKED_UP);
    assert.equal(pickupRes.body.data.delivery.deliveryOtp, undefined);

    const transitRes = await request(app)
      .post(`/api/delivery/${deliveryId}/transit`)
      .set('Authorization', `Bearer ${suresh.token}`)
      .send({ status: 'OUT_FOR_DELIVERY', lat: 22.735, lng: 75.875 });
    assert.equal(transitRes.status, 200);
    assert.equal(transitRes.body.data.delivery.status, DELIVERY_STATUSES.OUT_FOR_DELIVERY);

    const arrivedCustRes = await request(app)
      .post(`/api/delivery/${deliveryId}/transit`)
      .set('Authorization', `Bearer ${suresh.token}`)
      .send({ status: 'REACHED_CUSTOMER_LOCATION', lat: 22.742, lng: 75.884 });
    assert.equal(arrivedCustRes.status, 200);
    assert.equal(arrivedCustRes.body.data.delivery.status, DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION);

    // Buyer sees assigned rider & Delivery OTP
    const buyerTrackingRes = await request(app)
      .get(`/api/delivery/${deliveryId}`)
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(buyerTrackingRes.status, 200);
    assert.equal(buyerTrackingRes.body.data.delivery.riderId.fullName, 'Suresh');
    assert.equal(buyerTrackingRes.body.data.delivery.riderId.vehicleType, 'BIKE');
    const deliveryOtp = buyerTrackingRes.body.data.delivery.deliveryOtp;
    assert.match(deliveryOtp, /^[0-9]{6}$/);

    const badDeliveryOtp = await request(app)
      .post(`/api/delivery/${deliveryId}/verify-otp`)
      .set('Authorization', `Bearer ${suresh.token}`)
      .send({ otp: '111111' });
    assert.equal(badDeliveryOtp.status, 400);

    const deliveredRes = await request(app)
      .post(`/api/delivery/${deliveryId}/verify-otp`)
      .set('Authorization', `Bearer ${suresh.token}`)
      .send({ otp: deliveryOtp, proofNote: 'Handed over in sealed box' });
    assert.equal(deliveredRes.status, 200);
    assert.equal(deliveredRes.body.data.delivery.status, DELIVERY_STATUSES.DELIVERED);

    // Final sync check across Order, Listing, DeliveryRequest, DeliveryAssignment, Rider
    const [finalOrder, finalListing, finalReq, finalAssignment, sureshProfileAfter] = await Promise.all([
      Order.findById(orderId),
      Listing.findById(listing._id),
      DeliveryRequest.findById(requestId),
      DeliveryAssignment.findOne({ deliveryId, deliveryBoyUserId: suresh.user.id }),
      request(app).get('/api/delivery/rider/profile').set('Authorization', `Bearer ${suresh.token}`),
    ]);
    assert.equal(finalOrder.status, ORDER_STATUSES.DELIVERED);
    assert.equal(finalListing.status, LISTING_STATUSES.SOLD);
    assert.equal(finalReq.deliveryStatus, DELIVERY_REQUEST_STATUSES.DELIVERED);
    assert.equal(finalAssignment.assignmentStatus, DELIVERY_ASSIGNMENT_STATUSES.DELIVERED);
    assert.equal(sureshProfileAfter.body.data.rider.isAvailable, true);
    assert.equal(sureshProfileAfter.body.data.rider.completedDeliveries, 1);
    assert.equal(sureshProfileAfter.body.data.history.length, 1);
  });

  it('supports Customer CAR selection with SWAYYSL_DELIVERY and Seller manually assigning CAR Delivery Boy Vijay', async () => {
    await DeliveryPricing.findOneAndUpdate(
      { key: 'GLOBAL' },
      { $set: { key: 'GLOBAL', allowCodDelivery: true } },
      { upsert: true }
    );
    const { adminToken } = await setupAdmin();
    const { sellerToken, listing } = await createSellerWithListing({
      name: 'Car Electronics Seller',
      email: 'car.seller@swayysl.in',
      phone: '+919826201010',
      title: 'Apple iMac 24-inch M3 Desktop',
      price: 92000,
      weightKg: 9,
    });
    const buyer = await registerUser({
      name: 'Car Parcel Buyer',
      email: 'car.buyer@swayysl.in',
      phone: '+919826202020',
    });

    const vijay = await registerApproveAndSetRiderOnline(adminToken, {
      fullName: 'Vijay',
      email: 'vijay.car.swayysl@swayysl.in',
      phone: '+919800200001',
      vehicleType: 'CAR',
      vehicleModel: 'Maruti Dzire',
      registrationNumber: 'MP09CR3003',
      maxWeightKg: 120,
      documentNumber: 'MP09DL3009',
      lat: 22.721,
      lng: 75.859,
    });

    const ptb = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: listing._id.toString() });
    assert.equal(ptb.status, 201);

    const book = await request(app)
      .post('/api/delivery/book')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId: ptb.body.data.order._id,
        vehicleType: 'CAR',
        paymentMethod: 'COD_DELIVERY',
        dropoff: {
          fullName: 'Car Parcel Buyer',
          phone: '9826202020',
          addressLine: '55 AB Road',
          city: 'Indore',
          pincode: '452001',
          lat: 22.74,
          lng: 75.88,
        },
      });
    assert.equal(book.status, 201);
    const deliveryId = book.body.data.delivery._id;
    assert.equal(book.body.data.delivery.riderId, null);

    const sellerAccept = await request(app)
      .post(`/api/delivery/${deliveryId}/seller-accept`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ note: 'Accepted CAR delivery request' });
    assert.equal(sellerAccept.status, 200);
    assert.equal(sellerAccept.body.data.delivery.status, DELIVERY_STATUSES.SELLER_ACCEPTED);
    assert.equal(sellerAccept.body.data.delivery.riderId, null);

    const sellerEligible = await request(app)
      .get(`/api/delivery/${deliveryId}/eligible-riders`)
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(sellerEligible.status, 200);
    assert.equal(sellerEligible.body.data.eligibleRiders.length, 1);
    assert.equal(sellerEligible.body.data.eligibleRiders[0]._id, vijay.riderId);

    const assignRes = await request(app)
      .post(`/api/delivery/${deliveryId}/assign`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: vijay.riderId, reason: 'Car needed for iMac safety' });
    assert.equal(assignRes.status, 200);
    assert.equal(assignRes.body.data.delivery.status, DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED);
  });

  it('enforces OTP expiry/attempt lockout, step-skip guards, zero OTP leaks in notifications, Seller pickup confirmation & previousStatus history', async () => {
    const { adminToken } = await setupAdmin();
    const { sellerToken, sellerUser, listing } = await createSellerWithListing({
      name: 'Audit Seller',
      email: 'audit.seller@swayysl.in',
      phone: '+919826301010',
      title: 'Mechanical Keyboard Pro',
      price: 8500,
    });
    const { sellerToken: wrongSellerToken } = await createSellerWithListing({
      name: 'Wrong Audit Seller',
      email: 'wrong.audit.seller@swayysl.in',
      phone: '+919826302020',
      title: 'Mouse Pad',
      price: 900,
    });
    const buyer = await registerUser({
      name: 'Audit Buyer',
      email: 'audit.buyer@swayysl.in',
      phone: '+919826303030',
    });

    const rahul = await registerApproveAndSetRiderOnline(adminToken, {
      fullName: 'Rahul Audit',
      email: 'rahul.audit@swayysl.in',
      phone: '+919800300001',
      vehicleType: 'BIKE',
      vehicleModel: 'Honda Shine',
      registrationNumber: 'MP09BK7777',
      maxWeightKg: 15,
      documentNumber: 'MP09DL7777',
      lat: 22.72,
      lng: 75.858,
    });

    const ptb = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: listing._id.toString() });
    assert.equal(ptb.status, 201);

    const reqRes = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        orderId: ptb.body.data.order._id,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'BIKE',
        deliveryAddress: {
          fullName: 'Audit Buyer',
          phone: '9826303030',
          addressLine: '12AB Scheme 78',
          city: 'Indore',
          postalCode: '452010',
        },
      });
    assert.equal(reqRes.status, 201);
    const reqId = reqRes.body.data.deliveryRequest._id;

    // Seller sees masked contact & product details safely
    const sellerReqs = await request(app)
      .get('/api/delivery-requests/seller')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(sellerReqs.status, 200);
    assert.ok(sellerReqs.body.data.deliveryRequests[0].buyerContactMasked.endsWith('3030'));
    assert.equal(sellerReqs.body.data.deliveryRequests[0].buyerId.phone, undefined);

    const assignRes = await request(app)
      .post(`/api/delivery-requests/${reqId}/assign-rider`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ riderId: rahul.riderId });
    assert.equal(assignRes.status, 200);
    const deliveryId = assignRes.body.data.delivery._id;

    const accRes = await request(app)
      .post(`/api/delivery/${deliveryId}/accept`)
      .set('Authorization', `Bearer ${rahul.token}`);
    assert.equal(accRes.status, 200);

    // Skipping straight to OUT_FOR_DELIVERY or DELIVERED before PICKED_UP MUST fail cleanly (400)
    const skipTransit = await request(app)
      .post(`/api/delivery/${deliveryId}/transit`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ status: 'OUT_FOR_DELIVERY' });
    assert.equal(skipTransit.status, 400);

    const skipDeliverOtp = await request(app)
      .post(`/api/delivery/${deliveryId}/verify-otp`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ otp: '123456' });
    assert.equal(skipDeliverOtp.status, 400);

    // Fetch real Seller Pickup OTP from authenticated Seller endpoint
    const sellerView = await request(app)
      .get(`/api/delivery/${deliveryId}`)
      .set('Authorization', `Bearer ${sellerToken}`);
    const pickupOtp = sellerView.body.data.delivery.pickupOtp;
    assert.match(pickupOtp, /^[0-9]{6}$/);

    // Seller notification must NOT contain plaintext OTP
    const sellerNotif = await Notification.findOne({
      userId: sellerUser.id,
      category: 'DELIVERY',
    }).sort({ createdAt: -1 });
    assert.ok(sellerNotif);
    assert.equal(String(sellerNotif.metadata?.deliveryId), deliveryId);
    assert.equal(sellerNotif.metadata?.pickupOtp, undefined);
    assert.ok(!sellerNotif.body.includes(pickupOtp), 'Seller notification body must not embed plaintext Pickup OTP');

    // Expired OTP check -> 400
    await Delivery.updateOne(
      { _id: deliveryId },
      { $set: { pickupOtpExpiresAt: new Date(Date.now() - 60000) } }
    );
    const expiredAttempt = await request(app)
      .post(`/api/delivery/${deliveryId}/seller-confirm-pickup`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ otp: pickupOtp });
    assert.equal(expiredAttempt.status, 400);

    // Restore valid expiry & verify 5 wrong attempts lock out 6th attempt with 429
    await Delivery.updateOne(
      { _id: deliveryId },
      { $set: { pickupOtpExpiresAt: new Date(Date.now() + 600000), pickupOtpAttempts: 0 } }
    );
    for (let i = 0; i < 5; i += 1) {
      const bad = await request(app)
        .post(`/api/delivery/${deliveryId}/pickup`)
        .set('Authorization', `Bearer ${rahul.token}`)
        .send({ otp: '000000' });
      assert.equal(bad.status, 400);
    }
    const lockedAttempt = await request(app)
      .post(`/api/delivery/${deliveryId}/pickup`)
      .set('Authorization', `Bearer ${rahul.token}`)
      .send({ otp: pickupOtp });
    assert.equal(lockedAttempt.status, 429);

    // Unauthorized seller blocked from confirming pickup OTP -> 403
    await Delivery.updateOne({ _id: deliveryId }, { $set: { pickupOtpAttempts: 0 } });
    const wrongSellerConfirm = await request(app)
      .post(`/api/delivery/${deliveryId}/seller-confirm-pickup`)
      .set('Authorization', `Bearer ${wrongSellerToken}`)
      .send({ otp: pickupOtp });
    assert.equal(wrongSellerConfirm.status, 403);

    // Owning Seller confirms Pickup OTP directly -> PICKED_UP cleanly + statusHistory captures previousStatus!
    const sellerConfirm = await request(app)
      .post(`/api/delivery/${deliveryId}/seller-confirm-pickup`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ otp: pickupOtp });
    assert.equal(sellerConfirm.status, 200);
    assert.equal(sellerConfirm.body.data.delivery.status, DELIVERY_STATUSES.PICKED_UP);
    const lastHist = sellerConfirm.body.data.delivery.statusHistory.slice(-1)[0];
    assert.equal(lastHist.previousStatus, DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED);
    assert.equal(lastHist.status, DELIVERY_STATUSES.PICKED_UP);

    // Buyer sees Delivery OTP in authenticated tracking, while notification must NOT expose plaintext Delivery OTP
    const buyerTracking = await request(app)
      .get(`/api/delivery/${deliveryId}`)
      .set('Authorization', `Bearer ${buyer.token}`);
    const buyerDeliveryOtp = buyerTracking.body.data.delivery.deliveryOtp;
    assert.match(buyerDeliveryOtp, /^[0-9]{6}$/);

    const buyerNotif = await Notification.findOne({
      userId: buyer.user.id,
      category: 'DELIVERY',
    }).sort({ createdAt: -1 });
    assert.ok(buyerNotif);
    assert.equal(String(buyerNotif.metadata?.deliveryId), deliveryId);
    assert.equal(buyerNotif.metadata?.deliveryOtp, undefined);
    assert.ok(!buyerNotif.body.includes(buyerDeliveryOtp), 'Buyer notification body must not embed plaintext Delivery OTP');
  });

  it('returns accurate aggregated counts and server-side pagination across all 5 tabs in GET /api/delivery/seller/dashboard and fast seller login/dashboard', async () => {
    const { sellerUser, listing } = await createSellerWithListing({
      name: 'Fast Dash Seller',
      email: 'fastdash.seller@swayysl.in',
      phone: '9826401001',
      title: 'Fast Dash Monitor',
      price: 18500,
    });

    const sellerLoginRes = await request(app)
      .post('/api/seller/login')
      .send({ email: 'fastdash.seller@swayysl.in', password: 'Password123', identifier: 'fastdash.seller@swayysl.in' });
    assert.equal(sellerLoginRes.status, 200);
    assert.ok(sellerLoginRes.body.data.accessToken);
    assert.ok(sellerLoginRes.body.data.sessionId);
    const sellerToken = sellerLoginRes.body.data.accessToken;

    const overviewRes = await request(app)
      .get('/api/seller/dashboard')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(overviewRes.status, 200);
    assert.equal(overviewRes.body.data.summary.totalActiveListings, 1);

    const listing2 = await Listing.create({
      sellerId: sellerUser.id,
      title: 'Mechanical Keyboard Pro',
      category: 'Electronics',
      description: 'Tactile mechanical keyboard for dashboard pagination check.',
      condition: 'Like New',
      price: 6500,
      shippingWeightKg: 1.5,
      dimensions: { lengthCm: 30, widthCm: 20, heightCm: 10 },
      checkoutEnabled: true,
      supportedDeliveryMethods: ['SWAYYSL_DELIVERY', 'SELLER_DELIVERY', 'SELF_PICKUP'],
      inventoryQuantity: 1,
      location: { state: 'Madhya Pradesh', city: 'Indore', area: 'Palasia', pincode: '452001', lat: 22.7196, lng: 75.8577 },
      status: LISTING_STATUSES.ACTIVE,
    });
    const listing3 = await Listing.create({
      sellerId: sellerUser.id,
      title: 'Studio Microphone Kit',
      category: 'Electronics',
      description: 'Condenser studio mic for dashboard tab counts verification.',
      condition: 'Like New',
      price: 9200,
      shippingWeightKg: 1.5,
      dimensions: { lengthCm: 30, widthCm: 20, heightCm: 10 },
      checkoutEnabled: true,
      supportedDeliveryMethods: ['SWAYYSL_DELIVERY', 'SELLER_DELIVERY', 'SELF_PICKUP'],
      inventoryQuantity: 1,
      location: { state: 'Madhya Pradesh', city: 'Indore', area: 'Palasia', pincode: '452001', lat: 22.7196, lng: 75.8577 },
      status: LISTING_STATUSES.ACTIVE,
    });

    const buyer1 = await registerUser({ name: 'Dash Buyer 1', email: 'db1@swayysl.in', phone: '9826402001' });
    const buyer2 = await registerUser({ name: 'Dash Buyer 2', email: 'db2@swayysl.in', phone: '9826402002' });
    const buyer3 = await registerUser({ name: 'Dash Buyer 3', email: 'db3@swayysl.in', phone: '9826402003' });

    // 403 guard for buyer
    const unauthDash = await request(app)
      .get('/api/delivery/seller/dashboard')
      .set('Authorization', `Bearer ${buyer1.token}`);
    assert.equal(unauthDash.status, 403);

    // Order 1 stays AWAITING_DELIVERY_SELECTION -> awaitingCustomerMethod = 1
    const ptb1 = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer1.token}`)
      .send({ listingId: listing._id.toString() });
    assert.equal(ptb1.status, 201);

    // Order 2 -> SELLER_DELIVERY with BIKE -> awaitingAssignment = 1, pendingRequests = 1
    const ptb2 = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer2.token}`)
      .send({ listingId: listing2._id.toString() });
    assert.equal(ptb2.status, 201);
    const dr2 = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer2.token}`)
      .send({
        orderId: ptb2.body.data.order._id,
        deliveryMethod: 'SELLER_DELIVERY',
        vehicleType: 'BIKE',
        deliveryAddress: {
          fullName: 'Dash Buyer 2',
          phone: '9826402002',
          addressLine: '45 Vijay Nagar',
          city: 'Indore',
          postalCode: '452010',
        },
      });
    assert.equal(dr2.status, 201, JSON.stringify(dr2.body));

    // Order 3 -> SELF_PICKUP -> pendingRequests = 2 (does NOT increment awaitingAssignment)
    const ptb3 = await request(app)
      .post('/api/orders/process-to-buy')
      .set('Authorization', `Bearer ${buyer3.token}`)
      .send({ listingId: listing3._id.toString() });
    assert.equal(ptb3.status, 201);
    const dr3 = await request(app)
      .post('/api/delivery-requests')
      .set('Authorization', `Bearer ${buyer3.token}`)
      .send({
        orderId: ptb3.body.data.order._id,
        deliveryMethod: 'SELF_PICKUP',
        pickupSchedule: { preferredDate: '2026-12-22', timeSlot: '11:00 AM - 1:00 PM' },
      });
    assert.equal(dr3.status, 201);

    // Add 1 active booking (ASSIGNMENT_ACCEPTED -> pickupOtpPending = 1) + 1 completed DELIVERED booking
    await Delivery.create({
      bookingNumber: 'DLV-FAST-ACTIVE-1',
      orderId: new mongoose.Types.ObjectId(),
      listingId: listing._id,
      buyerId: buyer1.user.id,
      sellerId: sellerUser.id,
      deliveryMethod: 'SWAYYSL_DELIVERY',
      vehicleType: 'BIKE',
      quotation: {
        distanceKm: 4.5,
        estimatedMinutes: 25,
        baseFare: 30,
        distanceCharge: 36,
        deliveryTotal: 66,
        productAmount: 18500,
        grandTotal: 18566,
      },
      pickup: {
        contactName: 'Seller',
        addressLine: 'Palasia',
        city: 'Indore',
        pincode: '452001',
        lat: 22.7196,
        lng: 75.8577,
      },
      dropoff: {
        fullName: 'Buyer',
        addressLine: 'Vijay Nagar',
        city: 'Indore',
        pincode: '452010',
        lat: 22.7533,
        lng: 75.8937,
      },
      status: DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
    });
    await Delivery.create({
      bookingNumber: 'DLV-FAST-DONE-1',
      orderId: new mongoose.Types.ObjectId(),
      listingId: listing2._id,
      buyerId: buyer2.user.id,
      sellerId: sellerUser.id,
      deliveryMethod: 'SWAYYSL_DELIVERY',
      vehicleType: 'SCOOTER',
      quotation: {
        distanceKm: 3.2,
        estimatedMinutes: 20,
        baseFare: 35,
        distanceCharge: 32,
        deliveryTotal: 67,
        productAmount: 6500,
        grandTotal: 6567,
      },
      pickup: {
        contactName: 'Seller',
        addressLine: 'Palasia',
        city: 'Indore',
        pincode: '452001',
        lat: 22.7196,
        lng: 75.8577,
      },
      dropoff: {
        fullName: 'Buyer 2',
        addressLine: 'Bhawarkua',
        city: 'Indore',
        pincode: '452001',
        lat: 22.69,
        lng: 75.86,
      },
      status: DELIVERY_STATUSES.DELIVERED,
    });

    const tab1 = await request(app)
      .get('/api/delivery/seller/dashboard?tab=AWAITING_ASSIGNMENT&page=1&limit=10')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(tab1.status, 200);
    assert.deepEqual(tab1.body.data.counts, {
      awaitingAssignment: 1,
      activeDeliveries: 1,
      pickupOtpPending: 1,
      pendingRequests: 2,
      awaitingCustomerMethod: 1,
      completedDeliveries: 1,
      completedDeliveredSuccess: 1,
    });
    assert.equal(tab1.body.data.awaitingRequestItems.length, 1);

    const reqPage1 = await request(app)
      .get('/api/delivery/seller/dashboard?tab=REQUESTS&page=1&limit=1')
      .set('Authorization', `Bearer ${sellerToken}`);
    const reqPage2 = await request(app)
      .get('/api/delivery/seller/dashboard?tab=REQUESTS&page=2&limit=1')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(reqPage1.status, 200);
    assert.equal(reqPage2.status, 200);
    assert.equal(reqPage1.body.data.pagination.total, 2);
    assert.equal(reqPage1.body.data.pagination.totalPages, 2);
    assert.equal(reqPage1.body.data.pagination.hasNext, true);
    assert.equal(reqPage2.body.data.pagination.hasPrev, true);
    assert.notEqual(
      reqPage1.body.data.deliveryRequests[0]._id,
      reqPage2.body.data.deliveryRequests[0]._id
    );

    const [activeTab, awaitingTab, completedTab] = await Promise.all([
      request(app).get('/api/delivery/seller/dashboard?tab=ACTIVE').set('Authorization', `Bearer ${sellerToken}`),
      request(app).get('/api/delivery/seller/dashboard?tab=AWAITING_CUSTOMER').set('Authorization', `Bearer ${sellerToken}`),
      request(app).get('/api/delivery/seller/dashboard?tab=COMPLETED').set('Authorization', `Bearer ${sellerToken}`),
    ]);
    assert.equal(activeTab.body.data.deliveries.length, 1);
    assert.equal(awaitingTab.body.data.awaitingOrders.length, 1);
    assert.equal(completedTab.body.data.deliveries.length, 1);
  });
});
