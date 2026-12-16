import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import request from 'supertest';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_seller_panel_verification';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_for_seller_panel_verification';

const { default: app } = await import('../src/app.js');
const { initSocket } = await import('../src/socket/index.js');
const { resetSeedCache } = await import('../src/config/seedDefaults.js');
const { User, USER_ROLES } = await import('../src/models/User.js');
const { Seller } = await import('../src/models/Seller.js');
const { Listing } = await import('../src/models/Listing.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { Order } = await import('../src/models/Order.js');
const { Transaction } = await import('../src/models/Transaction.js');
const { Promotion } = await import('../src/models/Promotion.js');
const { Notification } = await import('../src/models/Notification.js');
const { SupportTicket } = await import('../src/models/SupportTicket.js');

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27100;
let mongodProcess = null;
let tempDbPath = null;
let httpServer = null;
let serverUrl = '';
const uploadedFilesToCleanup = [];
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Yeh test helper 'start local mongod' test environment setup aur execution se related hai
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

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8ffff3f0005fe02fea73581840000000049454e44ae426082',
  'hex'
);

// Yeh test lifecycle hook (before) database aur server test setup/cleanup se related hai
before(async () => {
  let uri = process.env.TEST_MONGO_URI;
  if (!uri && fs.existsSync(SYSTEM_MONGOD)) {
    tempDbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'swayysl-seller-mongo-'));
    mongodProcess = await startLocalMongod(tempDbPath, TEST_PORT);
    uri = `mongodb://127.0.0.1:${TEST_PORT}/swayysl_seller_test`;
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

// Yeh test lifecycle hook (after) database aur server test setup/cleanup se related hai
after(async () => {
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(resolve));
  }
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
  for (const relUrl of uploadedFilesToCleanup) {
    const absPath = path.join(backendRoot, relUrl.replace(/^\/+/, ''));
    if (fs.existsSync(absPath)) {
      try {
        fs.unlinkSync(absPath);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
});

// Yeh test lifecycle hook (beforeEach) database aur server test setup/cleanup se related hai
beforeEach(async () => {
  resetSeedCache();
  await Promise.all([
    User.deleteMany({}),
    Seller.deleteMany({}),
    Listing.deleteMany({}),
    Conversation.deleteMany({}),
    Message.deleteMany({}),
    Order.deleteMany({}),
    Transaction.deleteMany({}),
    Promotion.deleteMany({}),
    Notification.deleteMany({}),
    SupportTicket.deleteMany({}),
  ]);
});

// Yeh test suite 'Seller Panel — End-to-End Workflows, Real-time Chat & Security' module behaviors verify karne se related hai
describe('Seller Panel — End-to-End Workflows, Real-time Chat & Security', () => {
  // Yeh test case 'registers seller, prevents duplicate email/phone, verifies OTP with cooldown, and log' functionality test karne se related hai
  it('registers seller, prevents duplicate email/phone, verifies OTP with cooldown, and logs in via phone or email', async () => {
    const regPayload = {
      name: 'Rohan Mehta',
      email: 'rohan.seller@example.com',
      phone: '9826012345',
      password: 'Seller123',
      confirmPassword: 'Seller123',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      acceptTerms: true,
    };

    const regRes = await request(app).post('/api/seller/register').send(regPayload);
    assert.equal(regRes.status, 201);
    assert.ok(regRes.body.data.accessToken);
    assert.ok(regRes.body.data.devEmailOtp);
    assert.equal(regRes.body.data.seller.emailVerified, false);

    // Duplicate email rejected
    const dupEmail = await request(app).post('/api/seller/register').send({
      ...regPayload,
      phone: '9826099999',
    });
    assert.equal(dupEmail.status, 409);

    // Duplicate phone rejected
    const dupPhone = await request(app).post('/api/seller/register').send({
      ...regPayload,
      email: 'other@example.com',
    });
    assert.equal(dupPhone.status, 409);

    // Resend OTP cooldown enforced (429 within 60s)
    const resendSoon = await request(app)
      .post('/api/seller/resend-email-otp')
      .send({ email: regPayload.email });
    assert.equal(resendSoon.status, 429);

    // Verify email with OTP
    const verifyRes = await request(app).post('/api/seller/verify-email').send({
      email: regPayload.email,
      otp: regRes.body.data.devEmailOtp,
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.data.seller.emailVerified, true);

    // Login via mobile number
    const phoneLogin = await request(app).post('/api/seller/login').send({
      identifier: '9826012345',
      password: 'Seller123',
      rememberMe: true,
    });
    assert.equal(phoneLogin.status, 200);
    assert.ok(phoneLogin.body.data.accessToken);
  });

  // Yeh test case 'completes full lifecycle: media upload -> draft -> publish -> admin moderation -> pub' functionality test karne se related hai
  it('completes full lifecycle: media upload -> draft -> publish -> admin moderation -> public listing -> enquiry -> socket chat -> order -> earnings -> sold -> analytics', async () => {
    // 1. Register Seller & Admin & Buyer
    const sellerReg = await request(app).post('/api/seller/register').send({
      name: 'Kabir Electronics',
      email: 'kabir@example.com',
      phone: '9893011122',
      password: 'Seller123',
      confirmPassword: 'Seller123',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      acceptTerms: true,
    });
    const sellerToken = sellerReg.body.data.accessToken;
    const sellerId = sellerReg.body.data.user.id;
    assert.equal(sellerReg.body.data.seller.approvalStatus, 'PENDING');

    const buyerReg = await request(app).post('/api/auth/register').send({
      name: 'Ananya Buyer',
      email: 'ananya@example.com',
      phone: '9893055566',
      password: 'Buyer123',
      location: { city: 'Indore', state: 'MP', pincode: '452010' },
    });
    const buyerToken = buyerReg.body.data.accessToken;

    await User.create({
      name: 'Mod Admin',
      email: 'adminmod@example.com',
      password: 'Admin123',
      roles: [USER_ROLES.ADMIN],
      isVerified: true,
    });
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'adminmod@example.com',
      password: 'Admin123',
    });
    const adminToken = adminLogin.body.data.accessToken;

    // Approve seller via Admin KYC workflow so publishing & order management unlock
    const approveSellerRes = await request(app)
      .patch(`/api/admin/sellers/${sellerId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kycDecision: 'APPROVED', isVerifiedSeller: true });
    assert.equal(approveSellerRes.status, 200);

    // Switch approved seller into Seller Panel before publishing & seller-only calls
    const switchSellerRes = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ activeRole: 'SELLER' });
    assert.equal(switchSellerRes.status, 200);

    // 2. Check categories seeded
    const catRes = await request(app).get('/api/categories');
    assert.equal(catRes.status, 200);
    assert.equal(catRes.body.data.categories.length, 13);

    // 3. Upload valid PNG & reject forged binary masquerading as PNG
    const uploadOk = await request(app)
      .post('/api/listings/upload-media')
      .set('Authorization', `Bearer ${sellerToken}`)
      .attach('images', TINY_PNG, { filename: 'iphone.png', contentType: 'image/png' });
    assert.equal(uploadOk.status, 200);
    assert.equal(uploadOk.body.data.files.length, 1);
    const uploadedUrl = uploadOk.body.data.files[0].url;
    uploadedFilesToCleanup.push(uploadedUrl);

    const uploadFake = await request(app)
      .post('/api/listings/upload-media')
      .set('Authorization', `Bearer ${sellerToken}`)
      .attach('images', Buffer.from('NOT_A_REAL_PNG_FILE_PAYLOAD'), {
        filename: 'fake.png',
        contentType: 'image/png',
      });
    assert.equal(uploadFake.status, 400);

    // 4. Create Draft listing -> verify NOT in public feed
    const draftRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        title: 'iPhone 13 128GB Midnight Mint Condition',
        brand: 'Apple',
        model: 'iPhone 13',
        category: 'Mobiles & Tablets',
        subcategory: 'Smartphones',
        description: 'Well maintained iPhone 13 with original box, bill and 89% battery health.',
        condition: 'Like New',
        ageOfProduct: '14 months',
        warrantyAvailable: false,
        price: 34500,
        originalPrice: 59900,
        priceType: 'Negotiable',
        checkoutEnabled: true,
        images: [{ url: uploadedUrl, isCover: true, order: 0 }],
        location: { state: 'Madhya Pradesh', city: 'Indore', area: 'Vijay Nagar', pincode: '452010' },
        specifications: { ram: '4 GB', storage: '128 GB', batteryCondition: '85-94%' },
        action: 'DRAFT',
      });
    assert.equal(draftRes.status, 201);
    assert.equal(draftRes.body.data.listing.status, 'DRAFT');
    const listingId = draftRes.body.data.listing._id;

    // Buyer cannot edit seller's listing (ownership check 403)
    const hijackRes = await request(app)
      .put(`/api/listings/${listingId}`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ price: 100 });
    assert.equal(hijackRes.status, 403);

    // 5. Submit draft for approval -> still hidden from public until approved
    const submitRes = await request(app)
      .patch(`/api/listings/${listingId}/status`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ action: 'SUBMIT' });
    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.body.data.listing.status, 'PENDING_APPROVAL');

    const pubBefore = await request(app).get('/api/listings/public');
    assert.equal(pubBefore.body.data.items.length, 0);

    // 6. Admin approves listing -> appears on public customer feed
    const modRes = await request(app)
      .patch(`/api/admin/listings/${listingId}/moderate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVE' });
    assert.equal(modRes.status, 200);
    assert.equal(modRes.body.data.listing.status, 'ACTIVE');

    const pubAfter = await request(app).get('/api/listings/public');
    assert.equal(pubAfter.status, 200);
    assert.equal(pubAfter.body.data.items.length, 1);

    // 7. Buyer views listing (tracks view + protects seller private phone) & favourites it
    const viewRes = await request(app)
      .get(`/api/listings/${listingId}`)
      .set('Authorization', `Bearer ${buyerToken}`);
    assert.equal(viewRes.status, 200);
    assert.equal(viewRes.body.data.listing.viewsCount, 1);
    assert.equal(viewRes.body.data.listing.sellerProfileId.phone, undefined);

    const favRes = await request(app)
      .post(`/api/listings/${listingId}/favourite`)
      .set('Authorization', `Bearer ${buyerToken}`);
    assert.equal(favRes.status, 200);
    assert.equal(favRes.body.data.favourited, true);

    // 8. Connect Seller Socket.IO -> Buyer sends enquiry -> Seller gets real-time socket message & replies
    const socket = ioClient(serverUrl, {
      auth: { token: sellerToken },
      transports: ['websocket'],
    });
    await new Promise((resolve, reject) => {
      socket.on('connect', resolve);
      socket.on('connect_error', reject);
    });

    const receivedPromise = new Promise((resolve) => {
      // Yeh Socket.IO handler 'message:new' real-time communication manage karne se related hai
      socket.on('message:new', (msg) => {
        if (msg.text.includes('32,000')) resolve(msg);
      });
    });

    const enqRes = await request(app)
      .post(`/api/listings/${listingId}/enquire`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ text: 'Hi Kabir, will you accept ₹32,000 for pickup today?' });
    assert.equal(enqRes.status, 201);
    const convId = enqRes.body.data.conversation._id;

    const liveMsg = await receivedPromise;
    assert.ok(liveMsg.text.includes('32,000'));
    socket.disconnect();

    // Seller marks read via opening conversation and replies
    const convMsgs = await request(app)
      .get(`/api/messages/${convId}`)
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(convMsgs.status, 200);
    assert.equal(convMsgs.body.data.messages.length, 1);

    const replyRes = await request(app)
      .post('/api/messages')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ conversationId: convId, text: 'Sure, ₹33,000 final at Vijay Nagar!' });
    assert.equal(replyRes.status, 201);

    // 9. Buyer places platform order -> Seller accepts -> ships -> delivers -> checks earnings & requests payout
    const orderRes = await request(app)
      .post(`/api/listings/${listingId}/order`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        quantity: 1,
        paymentMethod: 'UPI_ESCROW',
        fullName: 'Ananya Buyer',
        city: 'Indore',
        state: 'MP',
        pincode: '452010',
        phone: '9893055566',
      });
    assert.equal(orderRes.status, 201);
    const orderId = orderRes.body.data.order._id;
    assert.equal(orderRes.body.data.order.shippingAddress.maskedPhone, 'XXXXXX5566');

    for (const step of [
      { status: 'ACCEPTED' },
      { status: 'PROCESSING' },
      { status: 'SHIPPED', carrier: 'Delhivery', trackingNumber: 'DLV998877' },
      { status: 'DELIVERED' },
    ]) {
      const stRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .send(step);
      assert.equal(stRes.status, 200);
    }

    const invRes = await request(app)
      .get(`/api/orders/${orderId}/invoice`)
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(invRes.status, 200);
    assert.equal(invRes.body.data.invoice.itemPrice, 34500);

    // Save UPI & request payout
    await request(app)
      .put('/api/seller/profile')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ bankDetails: { upiId: 'kabir@okaxis' } });

    const earningsRes = await request(app)
      .get('/api/payments/earnings')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(earningsRes.status, 200);
    assert.ok(earningsRes.body.data.availableBalance > 30000);

    const payoutRes = await request(app)
      .post('/api/payments/payout-request')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ amount: 5000, method: 'UPI' });
    assert.equal(payoutRes.status, 201);

    // 10. Promote listing & verify signed promotion checkout
    const promoInit = await request(app)
      .post('/api/promotions/checkout')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ listingId, planKey: 'FEATURED_LISTING' });
    assert.equal(promoInit.status, 201);

    const promoVerify = await request(app)
      .post('/api/promotions/verify')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        promotionId: promoInit.body.data.promotion._id,
        checkoutSignature: promoInit.body.data.checkout.checkoutSignature,
      });
    assert.equal(promoVerify.status, 200);
    assert.equal(promoVerify.body.data.promotion.status, 'ACTIVE');

    // 11. Mark listing as sold & verify analytics + dashboard + notifications + support
    const soldRes = await request(app)
      .post(`/api/listings/${listingId}/mark-sold`)
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(soldRes.status, 200);
    assert.equal(soldRes.body.data.listing.status, 'SOLD');

    const analyticsRes = await request(app)
      .get('/api/analytics/seller?range=30d')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(analyticsRes.status, 200);
    assert.equal(analyticsRes.body.data.kpis.totalListingViews, 1);
    assert.equal(analyticsRes.body.data.kpis.buyerEnquiries, 1);
    assert.equal(analyticsRes.body.data.kpis.soldListings, 1);

    const dashRes = await request(app)
      .get('/api/seller/dashboard')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.body.data.summary.soldProducts, 1);
    assert.ok(dashRes.body.data.summary.totalRevenue > 30000);

    const notifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(notifRes.status, 200);
    assert.ok(notifRes.body.data.items.length >= 3);

    const ticketRes = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        type: 'SUPPORT',
        category: 'Payouts',
        subject: 'Checking payout settlement schedule',
        description: 'Testing support ticket creation from Seller Panel help center.',
      });
    assert.equal(ticketRes.status, 201);
    assert.equal(sellerId.length > 0, true);
  });
});
