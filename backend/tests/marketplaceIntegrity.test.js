import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import request from 'supertest';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_marketplace_integrity_suite';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_for_marketplace_integrity_suite';

const { default: app } = await import('../src/app.js');
const { initSocket } = await import('../src/socket/index.js');
const { resetSeedCache } = await import('../src/config/seedDefaults.js');
const { User, USER_ROLES, SELLER_STATUSES, RIDER_STATUSES } = await import('../src/models/User.js');
const { Seller, SELLER_APPROVAL_STATUSES } = await import('../src/models/Seller.js');
const { SellerStaff, STAFF_ROLES, STAFF_PERMISSIONS } = await import('../src/models/SellerStaff.js');
const { AdminRole } = await import('../src/models/AdminRole.js');
const { Listing, LISTING_STATUSES } = await import('../src/models/Listing.js');
const { Order, ORDER_STATUSES } = await import('../src/models/Order.js');
const { Delivery, DELIVERY_STATUSES, DELIVERY_PAYMENT_STATUSES } = await import('../src/models/Delivery.js');
const { Transaction, TRANSACTION_TYPES, TRANSACTION_STATUSES } = await import('../src/models/Transaction.js');
const { PlatformReport } = await import('../src/models/PlatformReport.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27114;
let mongodProcess = null;
let tempDbPath = null;
let httpServer = null;
let serverUrl = '';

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
    const timer = setTimeout(() => reject(new Error('Timed out starting mongod')), 15000);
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
    tempDbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'swayysl-integrity-mongo-'));
    mongodProcess = await startLocalMongod(tempDbPath, TEST_PORT);
    uri = `mongodb://127.0.0.1:${TEST_PORT}/swayysl_integrity_test`;
  } else if (!uri) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    const mem = await MongoMemoryServer.create();
    mongodProcess = { kill: () => mem.stop() };
    uri = mem.getUri();
  }
  await mongoose.connect(uri);
  httpServer = http.createServer(app);
  initSocket(httpServer);
  await new Promise((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => {
      const addr = httpServer.address();
      serverUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => {
    if (httpServer) httpServer.close(() => resolve());
    else resolve();
  });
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
      // Ignore Windows file lock on temp db cleanup
    }
  }
});

beforeEach(async () => {
  resetSeedCache();
  await Promise.all(
    Object.values(mongoose.connection.collections).map((c) => c.deleteMany({}))
  );
});

async function createUserAndLogin({
  name,
  email,
  phone,
  roles = [USER_ROLES.BUYER],
  activeRole = USER_ROLES.BUYER,
  sellerStatus = SELLER_STATUSES.NOT_APPLIED,
  riderStatus = RIDER_STATUSES.NOT_APPLIED,
}) {
  const user = await User.create({
    name,
    email,
    phone,
    password: 'Password123',
    role: activeRole,
    roles,
    activeRole,
    sellerStatus,
    riderStatus,
    isVerified: true,
    isEmailVerified: true,
  });
  const loginRes = await request(app).post('/api/auth/login').send({
    email,
    password: 'Password123',
  });
  assert.equal(loginRes.status, 200);
  return { user, token: loginRes.body.data.accessToken };
}

describe('SWAYYSL Marketplace Integrity & Regression Fixes', () => {
  it('never leaks DRAFT, EXPIRED, or SUSPENDED listings when combining search q + includeSold=true', async () => {
    const sellerAuth = await createUserAndLogin({
      name: 'Search Seller',
      email: 'search.seller@test.in',
      phone: '9826050001',
      roles: [USER_ROLES.BUYER, USER_ROLES.SELLER],
      activeRole: USER_ROLES.SELLER,
      sellerStatus: SELLER_STATUSES.APPROVED,
    });
    await Seller.create({
      userId: sellerAuth.user._id,
      displayName: 'Tech Resale Hub',
      email: 'search.seller@test.in',
      phone: '9826050001',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      approvalStatus: SELLER_APPROVAL_STATUSES.APPROVED,
      isActive: true,
      isVerifiedSeller: true,
    });

    await Promise.all([
      Listing.create({
        sellerId: sellerAuth.user._id,
        title: 'MacBook Pro M3 Active',
        description: 'Barely used MacBook Pro',
        category: 'Computers & Laptops',
        price: 115000,
        location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
        status: LISTING_STATUSES.ACTIVE,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      }),
      Listing.create({
        sellerId: sellerAuth.user._id,
        title: 'MacBook Air M2 Sold',
        description: 'Previously sold MacBook Air',
        category: 'Computers & Laptops',
        price: 75000,
        location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
        status: LISTING_STATUSES.SOLD,
      }),
      Listing.create({
        sellerId: sellerAuth.user._id,
        title: 'MacBook Private Draft',
        description: 'Unpublished draft MacBook',
        category: 'Computers & Laptops',
        price: 65000,
        location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
        status: LISTING_STATUSES.DRAFT,
      }),
      Listing.create({
        sellerId: sellerAuth.user._id,
        title: 'MacBook Suspended Violation',
        description: 'Moderated suspended MacBook',
        category: 'Computers & Laptops',
        price: 55000,
        location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
        status: LISTING_STATUSES.SUSPENDED,
      }),
    ]);

    const res = await request(app).get('/api/listings/public?q=MacBook&includeSold=true');
    assert.equal(res.status, 200);
    const titles = (res.body.data.items || []).map((i) => i.title);
    assert.ok(titles.includes('MacBook Pro M3 Active'));
    assert.ok(titles.includes('MacBook Air M2 Sold'));
    assert.equal(titles.includes('MacBook Private Draft'), false);
    assert.equal(titles.includes('MacBook Suspended Violation'), false);
  });

  it('serves Super Admin reports without StrictPopulateError and updates maxServiceDistanceKm', async () => {
    const superAdmin = await createUserAndLogin({
      name: 'Super Governor',
      email: 'super.integrity@test.in',
      phone: '9826050002',
      roles: [USER_ROLES.SUPER_ADMIN],
      activeRole: USER_ROLES.SUPER_ADMIN,
    });
    const reporter = await createUserAndLogin({
      name: 'Buyer Reporter',
      email: 'buyer.reporter@test.in',
      phone: '9826050003',
    });

    await PlatformReport.create({
      reporterId: reporter.user._id,
      targetType: 'LISTING',
      targetId: new mongoose.Types.ObjectId().toString(),
      reportType: 'FAKE_PRODUCT',
      description: 'Duplicate suspicious listing images detected by buyer.',
      status: 'UNDER_REVIEW',
    });

    const repRes = await request(app)
      .get('/api/super-admin/reports')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    assert.equal(repRes.status, 200);
    assert.equal(repRes.body.data.reports.length, 1);
    assert.equal(repRes.body.data.openReports, 1);

    const cfgRes = await request(app)
      .put('/api/admin/delivery-config/pricing')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ maxServiceDistanceKm: 95 });
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.body.data.pricingConfig.maxServiceDistanceKm, 95);

    const saCfgRes = await request(app)
      .put('/api/super-admin/delivery-pricing')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ maxServiceDistanceKm: 110 });
    assert.equal(saCfgRes.status, 200);
    assert.equal(saCfgRes.body.data.pricingConfig.maxServiceDistanceKm, 110);
  });

  it('enforces buyer attachment upload RBAC, active SellerStaff delivery queue access, and inactive AdminRole blocking', async () => {
    const buyer = await createUserAndLogin({
      name: 'Dispute Buyer',
      email: 'buyer.dispute@test.in',
      phone: '9826050004',
    });

    const tinyPng = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );

    const uploadRes = await request(app)
      .post('/api/support/upload-attachment')
      .set('Authorization', `Bearer ${buyer.token}`)
      .attach('document', tinyPng, { filename: 'evidence.png', contentType: 'image/png' });
    assert.equal(uploadRes.status, 200);
    assert.ok(uploadRes.body.data.url);

    // Seller-only support tickets endpoint must still block plain buyer
    const blockedTicketRes = await request(app)
      .get('/api/support/tickets')
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(blockedTicketRes.status, 403);

    // Seller + Active Staff Delivery Queue check
    const owner = await createUserAndLogin({
      name: 'Store Owner',
      email: 'owner.staff@test.in',
      phone: '9826050005',
      roles: [USER_ROLES.BUYER, USER_ROLES.SELLER],
      activeRole: USER_ROLES.SELLER,
      sellerStatus: SELLER_STATUSES.APPROVED,
    });
    await Seller.create({
      userId: owner.user._id,
      displayName: 'Owner Shop',
      email: 'owner.staff@test.in',
      phone: '9826050005',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      approvalStatus: SELLER_APPROVAL_STATUSES.APPROVED,
      isActive: true,
      isVerifiedSeller: true,
    });

    const staffMember = await createUserAndLogin({
      name: 'Staff Order Agent',
      email: 'staff.agent@test.in',
      phone: '9826050006',
    });
    await SellerStaff.create({
      ownerUserId: owner.user._id,
      staffUserId: staffMember.user._id,
      invitedBy: owner.user._id,
      email: 'staff.agent@test.in',
      name: 'Staff Order Agent',
      role: STAFF_ROLES.SUPPORT_AGENT,
      permissions: [STAFF_PERMISSIONS.MANAGE_ORDERS],
      status: 'ACTIVE',
    });

    const staffDelRes = await request(app)
      .get('/api/delivery/seller/orders')
      .set('Authorization', `Bearer ${staffMember.token}`);
    assert.equal(staffDelRes.status, 200);

    // Suspended/inactive AdminRole must be denied rider KYC & admin delivery routes
    const suspendedAdmin = await createUserAndLogin({
      name: 'Inactive Ops Admin',
      email: 'inactive.admin@test.in',
      phone: '9826050007',
      roles: [USER_ROLES.ADMIN],
      activeRole: USER_ROLES.ADMIN,
    });
    await AdminRole.create({
      userId: suspendedAdmin.user._id,
      assignedBy: owner.user._id,
      roleTitle: 'Delivery Ops',
      permissions: ['MANAGE_DELIVERIES'],
      isActive: false,
    });

    const blockedAdminRes = await request(app)
      .get('/api/admin/deliveries')
      .set('Authorization', `Bearer ${suspendedAdmin.token}`);
    assert.equal(blockedAdminRes.status, 403);
  });

  it('handles Socket.IO delivery:join authorization & typing broadcast cleanly without ReferenceError', async () => {
    const seller = await createUserAndLogin({
      name: 'Socket Seller',
      email: 'socket.seller@test.in',
      phone: '9826050008',
      roles: [USER_ROLES.BUYER, USER_ROLES.SELLER],
      activeRole: USER_ROLES.SELLER,
      sellerStatus: SELLER_STATUSES.APPROVED,
    });
    const buyer = await createUserAndLogin({
      name: 'Socket Buyer',
      email: 'socket.buyer@test.in',
      phone: '9826050009',
    });

    const listing = await Listing.create({
      sellerId: seller.user._id,
      title: 'Sony Camera Socket Test',
      description: 'Socket integration test item',
      category: 'Electronics',
      price: 45000,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001', lat: 22.7196, lng: 75.8577 },
      status: LISTING_STATUSES.ACTIVE,
    });
    const order = await Order.create({
      orderNumber: 'ORD-SOCK-1001',
      listingId: listing._id,
      sellerId: seller.user._id,
      buyerId: buyer.user._id,
      quantity: 1,
      itemPrice: 45000,
      platformFee: 900,
      totalAmount: 45000,
      status: ORDER_STATUSES.CONFIRMED,
      paymentMethod: 'COD',
    });
    const delivery = await Delivery.create({
      bookingNumber: 'DLV-SOCK-1001',
      orderId: order._id,
      listingId: listing._id,
      buyerId: buyer.user._id,
      sellerId: seller.user._id,
      vehicleType: 'TWO_WHEELER',
      quotation: {
        distanceKm: 5,
        estimatedMinutes: 25,
        baseFare: 30,
        distanceCharge: 40,
        deliveryTotal: 70,
        productAmount: 45000,
        grandTotal: 45070,
      },
      pickup: {
        contactName: 'Socket Seller',
        addressLine: 'Vijay Nagar',
        city: 'Indore',
        lat: 22.75,
        lng: 75.89,
      },
      dropoff: {
        fullName: 'Socket Buyer',
        addressLine: 'Palasia',
        city: 'Indore',
        lat: 22.72,
        lng: 75.88,
      },
      status: DELIVERY_STATUSES.RIDER_ACCEPTED,
      paymentStatus: DELIVERY_PAYMENT_STATUSES.PAID,
    });
    const conv = await Conversation.create({
      listingId: listing._id,
      buyerId: buyer.user._id,
      sellerId: seller.user._id,
    });

    const buyerSock = ioClient(serverUrl, {
      auth: { token: buyer.token },
      transports: ['websocket'],
    });
    const sellerSock = ioClient(serverUrl, {
      auth: { token: seller.token },
      transports: ['websocket'],
    });

    await Promise.all([
      new Promise((res, rej) => {
        buyerSock.on('connect', res);
        buyerSock.on('connect_error', rej);
      }),
      new Promise((res, rej) => {
        sellerSock.on('connect', res);
        sellerSock.on('connect_error', rej);
      }),
    ]);

    try {
      buyerSock.emit('delivery:join', delivery._id.toString());
      buyerSock.emit('conversation:join', conv._id.toString());
      sellerSock.emit('conversation:join', conv._id.toString());

      const typingEvent = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Did not receive conversation:typing event')), 4000);
        sellerSock.on('conversation:typing', (payload) => {
          clearTimeout(timer);
          resolve(payload);
        });
        setTimeout(() => {
          buyerSock.emit('typing', { conversationId: conv._id.toString(), isTyping: true });
        }, 120);
      });

      assert.equal(typingEvent.conversationId, conv._id.toString());
      assert.equal(typingEvent.isTyping, true);
    } finally {
      buyerSock.disconnect();
      sellerSock.disconnect();
    }
  });

  it('keeps RIDER_EARNING transactions isolated from seller payment ledger', async () => {
    const dualUser = await createUserAndLogin({
      name: 'Dual Seller Rider',
      email: 'dual.ledger@test.in',
      phone: '9826050010',
      roles: [USER_ROLES.BUYER, USER_ROLES.SELLER, USER_ROLES.RIDER],
      activeRole: USER_ROLES.SELLER,
      sellerStatus: SELLER_STATUSES.APPROVED,
      riderStatus: RIDER_STATUSES.APPROVED,
    });
    await Seller.create({
      userId: dualUser.user._id,
      displayName: 'Dual Store',
      email: 'dual.ledger@test.in',
      phone: '9826050010',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      approvalStatus: SELLER_APPROVAL_STATUSES.APPROVED,
      isActive: true,
      isVerifiedSeller: true,
    });

    await Promise.all([
      Transaction.create({
        sellerId: dualUser.user._id,
        type: TRANSACTION_TYPES.ORDER_PAYMENT,
        grossAmount: 10000,
        platformFee: 200,
        netAmount: 9800,
        status: TRANSACTION_STATUSES.COMPLETED,
        reference: 'SALE-TX-1',
      }),
      Transaction.create({
        sellerId: dualUser.user._id,
        type: TRANSACTION_TYPES.RIDER_EARNING,
        grossAmount: 120,
        platformFee: 18,
        netAmount: 102,
        status: TRANSACTION_STATUSES.COMPLETED,
        reference: 'RIDER-TX-1',
      }),
    ]);

    const switchDualToSeller = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${dualUser.token}`)
      .send({ activeRole: 'SELLER' });
    assert.equal(switchDualToSeller.status, 200);

    const ledgerRes = await request(app)
      .get('/api/payments/seller')
      .set('Authorization', `Bearer ${switchDualToSeller.body?.data?.accessToken || dualUser.token}`);
    assert.equal(ledgerRes.status, 200);
    const txs = ledgerRes.body.data.transactions || [];
    assert.equal(txs.length, 1);
    assert.equal(txs[0].type, TRANSACTION_TYPES.ORDER_PAYMENT);
  });

  it('supports cursor pagination (?before=) on conversation messages without duplicates and maintains participant isolation', async () => {
    const seller = await createUserAndLogin({
      name: 'Paged Chat Seller',
      email: 'paged.chat.seller@test.in',
      phone: '9826050011',
      roles: [USER_ROLES.BUYER, USER_ROLES.SELLER],
      activeRole: USER_ROLES.SELLER,
      sellerStatus: SELLER_STATUSES.APPROVED,
    });
    const buyer = await createUserAndLogin({
      name: 'Paged Chat Buyer',
      email: 'paged.chat.buyer@test.in',
      phone: '9826050012',
    });
    const outsider = await createUserAndLogin({
      name: 'Paged Chat Outsider',
      email: 'paged.chat.outsider@test.in',
      phone: '9826050013',
    });

    const listing = await Listing.create({
      sellerId: seller.user._id,
      title: 'Paged Chat Monitor',
      description: 'Cursor pagination listing test',
      category: 'Electronics',
      price: 18500,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: LISTING_STATUSES.ACTIVE,
    });
    const conv = await Conversation.create({
      listingId: listing._id,
      buyerId: buyer.user._id,
      sellerId: seller.user._id,
    });

    const baseTime = Date.now() - 60000;
    const seededMessages = Array.from({ length: 15 }, (_, idx) => ({
      conversationId: conv._id,
      senderId: idx % 2 === 0 ? buyer.user._id : seller.user._id,
      receiverId: idx % 2 === 0 ? seller.user._id : buyer.user._id,
      type: 'text',
      text: `msg-${idx + 1}`,
      createdAt: new Date(baseTime + idx * 1000),
      updatedAt: new Date(baseTime + idx * 1000),
    }));
    await Message.insertMany(seededMessages);

    // Non-participant must remain blocked (403)
    const outsiderRes = await request(app)
      .get(`/api/messages/${conv._id}?limit=10`)
      .set('Authorization', `Bearer ${outsider.token}`);
    assert.equal(outsiderRes.status, 403);

    // Latest page returns newest 10 chronologically (msg-6 .. msg-15) with hasMore=true
    const page1 = await request(app)
      .get(`/api/messages/${conv._id}?limit=10`)
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(page1.status, 200);
    assert.equal(page1.body.data.messages.length, 10);
    assert.equal(page1.body.data.messages[0].text, 'msg-6');
    assert.equal(page1.body.data.messages[9].text, 'msg-15');
    assert.equal(page1.body.data.pagination.hasMore, true);
    assert.equal(page1.body.data.pagination.total, 15);
    assert.ok(page1.body.data.pagination.oldestCursor);

    // Older slice using ?before=<oldestCursor> returns remaining 5 chronologically (msg-1 .. msg-5) with zero overlap
    const page2 = await request(app)
      .get(`/api/messages/${conv._id}?before=${encodeURIComponent(page1.body.data.pagination.oldestCursor)}&limit=10`)
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(page2.status, 200);
    assert.equal(page2.body.data.messages.length, 5);
    assert.equal(page2.body.data.messages[0].text, 'msg-1');
    assert.equal(page2.body.data.messages[4].text, 'msg-5');
    assert.equal(page2.body.data.pagination.hasMore, false);

    const uniqueIds = new Set([
      ...page1.body.data.messages.map((m) => String(m._id)),
      ...page2.body.data.messages.map((m) => String(m._id)),
    ]);
    assert.equal(uniqueIds.size, 15);
  });

  it('rejects Socket.IO handshake when JWT tokenVersion becomes stale after tokenVersion increment', async () => {
    const authUser = await createUserAndLogin({
      name: 'Socket Version Guard User',
      email: 'socket.tv.guard@test.in',
      phone: '9826050014',
    });

    // Valid tokenVersion succeeds initially
    const validSock = ioClient(serverUrl, {
      auth: { token: authUser.token },
      transports: ['websocket'],
    });
    await new Promise((resolve, reject) => {
      validSock.on('connect', resolve);
      validSock.on('connect_error', reject);
    });
    validSock.disconnect();

    // Bump tokenVersion (e.g., password reset / global session invalidation)
    await User.updateOne({ _id: authUser.user._id }, { $inc: { tokenVersion: 1 } });

    const staleSock = ioClient(serverUrl, {
      auth: { token: authUser.token },
      transports: ['websocket'],
    });
    try {
      const errMsg = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Expected stale Socket.IO handshake to fail')), 4000);
        staleSock.on('connect', () => {
          clearTimeout(timer);
          reject(new Error('Stale Socket.IO connection unexpectedly succeeded'));
        });
        staleSock.on('connect_error', (err) => {
          clearTimeout(timer);
          resolve(err?.message || '');
        });
      });
      assert.match(errMsg, /Session expired or invalidated/i);
    } finally {
      staleSock.disconnect();
    }
  });
});
