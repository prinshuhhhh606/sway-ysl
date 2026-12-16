import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import request from 'supertest';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_prod_readiness_verification';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_for_prod_readiness_verification';

const { default: app } = await import('../src/app.js');
const { SWAYYSL_BACKEND_API_CATALOG } = await import('../src/all-apis/allProjectApis.js');
const { initSocket } = await import('../src/socket/index.js');
const { env } = await import('../src/config/env.js');
const { clearRefreshCookie, setRefreshCookie } = await import('../src/utils/cookies.js');
const { resetSeedCache } = await import('../src/config/seedDefaults.js');
const { User, USER_ROLES } = await import('../src/models/User.js');
const { Seller } = await import('../src/models/Seller.js');
const { Listing } = await import('../src/models/Listing.js');
const { Deal } = await import('../src/models/Deal.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Offer } = await import('../src/models/Offer.js');
const { Order } = await import('../src/models/Order.js');
const { Transaction } = await import('../src/models/Transaction.js');
const { ScheduledJob } = await import('../src/models/ScheduledJob.js');
const { Notification } = await import('../src/models/Notification.js');
const { AuditLog } = await import('../src/models/AuditLog.js');
const { PriceAlert } = await import('../src/models/PriceAlert.js');
const { runDueJobs } = await import('../src/services/jobQueue.service.js');
const { recordAuditLog } = await import('../src/services/audit.service.js');

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27103;
let mongodProcess = null;
let tempDbPath = null;
let httpServer = null;
let serverUrl = '';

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

// Yeh test lifecycle hook (before) database aur server test setup/cleanup se related hai
before(async () => {
  let uri = process.env.TEST_MONGO_URI;
  if (!uri && fs.existsSync(SYSTEM_MONGOD)) {
    tempDbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'swayysl-prod-mongo-'));
    mongodProcess = await startLocalMongod(tempDbPath, TEST_PORT);
    uri = `mongodb://127.0.0.1:${TEST_PORT}/swayysl_prod_readiness_test`;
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
      // Ignore Windows cleanup lock
    }
  }
});

// Yeh test lifecycle hook (beforeEach) database aur server test setup/cleanup se related hai
beforeEach(async () => {
  resetSeedCache();
  await Promise.all(
    Object.values(mongoose.connection.collections).map((c) => c.deleteMany({}))
  );
});

// Yeh test helper 'register customer user' test environment setup aur execution se related hai
async function registerCustomerUser({ name, email, phone, password = 'Password123' }) {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    phone,
    password,
    confirmPassword: password,
  });
  assert.equal(res.status, 201);
  return {
    token: res.body.data.accessToken,
    user: res.body.data.user,
  };
}

// Yeh test helper 'create seller and buyer' test environment setup aur execution se related hai
async function createSellerAndBuyer() {
  const sellerAuth = await registerCustomerUser({
    name: 'Aarav Seller',
    email: 'aarav.seller@test.in',
    phone: '9826011111',
  });
  const onboard = await request(app)
    .post('/api/seller/onboard')
    .set('Authorization', `Bearer ${sellerAuth.token}`)
    .send({
      phone: '9826011111',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      businessName: 'Aarav Tech Studio',
      acceptTerms: true,
    });
  assert.equal(onboard.status, 201);

  const buyerAuth = await registerCustomerUser({
    name: 'Meera Buyer',
    email: 'meera.buyer@test.in',
    phone: '9826022222',
  });

  await User.create({
    name: 'Root Super Admin',
    email: 'root@swayysl.in',
    password: 'Password123',
    roles: [USER_ROLES.SUPER_ADMIN],
    isVerified: true,
  });
  const saLogin = await request(app).post('/api/auth/login').send({
    email: 'root@swayysl.in',
    password: 'Password123',
  });
  assert.equal(saLogin.status, 200);

  // Super Admin approves seller account so downstream listing/order/payout E2E flows run cleanly
  const approveSeller = await request(app)
    .patch(`/api/admin/sellers/${sellerAuth.user.id}/verify`)
    .set('Authorization', `Bearer ${saLogin.body.data.accessToken}`)
    .send({ kycDecision: 'APPROVED', isVerifiedSeller: true });
  assert.equal(approveSeller.status, 200);

  const sellerBaseToken = onboard.body.data.accessToken || sellerAuth.token;
  const sellerActiveSwitch = await request(app)
    .patch('/api/auth/active-role')
    .set('Authorization', `Bearer ${sellerBaseToken}`)
    .send({ activeRole: 'SELLER' });
  assert.equal(sellerActiveSwitch.status, 200);

  return {
    seller: {
      ...sellerAuth,
      user: sellerActiveSwitch.body?.data?.user || onboard.body.data.user,
      token: sellerActiveSwitch.body?.data?.accessToken || sellerBaseToken,
    },
    buyer: buyerAuth,
    superAdmin: { user: saLogin.body.data.user, token: saLogin.body.data.accessToken },
  };
}

// Yeh test helper 'create deal conversation' test environment setup aur execution se related hai
async function createDealConversation({ seller, buyer, title, price }) {
  const listing = await Listing.create({
    sellerId: seller.user.id,
    title,
    category: 'Electronics',
    description: 'A listing created for direct deal workflow testing.',
    price,
    inventoryQuantity: 1,
    location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
    status: 'ACTIVE',
  });
  const messageResponse = await request(app)
    .post('/api/messages')
    .set('Authorization', `Bearer ${buyer.token}`)
    .send({ listingId: listing._id.toString(), text: 'OK done' });
  assert.equal(messageResponse.status, 201);
  const conversation = await Conversation.findOne({
    listingId: listing._id,
    buyerId: buyer.user.id,
    sellerId: seller.user.id,
  });
  assert.ok(conversation);
  return { listing, conversation };
}

// Yeh test suite 'Production Readiness — Security, Onboarding, Payments, Webhooks, RBAC, Jobs, Sockets ' module behaviors verify karne se related hai
describe('Production Readiness — Security, Onboarding, Payments, Webhooks, RBAC, Jobs, Sockets & Voice', () => {
  // Yeh test case 'requires explicit participant acceptance, enforces one agreed price, and only complet' functionality test karne se related hai
  it('requires explicit participant acceptance, enforces one agreed price, and only completes inventory after both parties confirm', async () => {
    const { seller, buyer } = await createSellerAndBuyer();
    const { listing, conversation } = await createDealConversation({
      seller,
      buyer,
      title: 'Direct Deal Headphones',
      price: 600,
    });
    assert.equal(await Deal.countDocuments({ conversationId: conversation._id }), 0);

    const requestBody = {
      listingId: listing._id.toString(),
      conversationId: conversation._id.toString(),
      finalAgreedPrice: 450,
    };
    const created = await request(app)
      .post('/api/deals')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send(requestBody);
    assert.equal(created.status, 201);
    assert.equal(created.body.data.deal.status, 'NEGOTIATING');

    const duplicate = await request(app)
      .post('/api/deals')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send(requestBody);
    assert.equal(duplicate.status, 201);
    assert.equal(duplicate.body.data.deal._id, created.body.data.deal._id);
    assert.equal(await Deal.countDocuments({ conversationId: conversation._id }), 1);

    const initiatorCannotAccept = await request(app)
      .patch(`/api/deals/${created.body.data.deal._id}/accept`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ agreedPrice: 450 });
    assert.equal(initiatorCannotAccept.status, 403);

    const sellerCannotChangePrice = await request(app)
      .patch(`/api/deals/${created.body.data.deal._id}/accept`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ agreedPrice: 451 });
    assert.equal(sellerCannotChangePrice.status, 409);

    const outsider = await registerCustomerUser({
      name: 'Unrelated User',
      email: 'unrelated.user@test.in',
      phone: '9826033333',
    });
    const unauthorizedRead = await request(app)
      .get(`/api/deals/${created.body.data.deal._id}`)
      .set('Authorization', `Bearer ${outsider.token}`);
    assert.equal(unauthorizedRead.status, 403);

    const accepted = await request(app)
      .patch(`/api/deals/${created.body.data.deal._id}/accept`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ agreedPrice: 450 });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.data.deal.status, 'SELLER_CONFIRMED');
    let unchangedListing = await Listing.findById(listing._id);
    assert.equal(unchangedListing.status, 'ACTIVE');
    assert.equal(unchangedListing.inventoryQuantity, 1);
    assert.equal(unchangedListing.reservedQuantity, 1);
    assert.equal(await Order.countDocuments({ listingId: listing._id }), 0);

    const buyerDeals = await request(app)
      .get(`/api/deals/conversation/${conversation._id}`)
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(buyerDeals.status, 200);
    assert.equal(buyerDeals.body.data.deals[0].status, 'SELLER_CONFIRMED');

    const buyerCompletion = await request(app)
      .patch(`/api/deals/${created.body.data.deal._id}/confirm`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({});
    assert.equal(buyerCompletion.status, 200);
    unchangedListing = await Listing.findById(listing._id);
    assert.equal(unchangedListing.status, 'ACTIVE');
    assert.equal(unchangedListing.inventoryQuantity, 1);

    const sellerCompletion = await request(app)
      .patch(`/api/deals/${created.body.data.deal._id}/confirm`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({});
    assert.equal(sellerCompletion.status, 200);
    assert.equal(sellerCompletion.body.data.deal.status, 'COMPLETED');
    const completedListing = await Listing.findById(listing._id);
    assert.equal(completedListing.status, 'SOLD');
    assert.equal(completedListing.inventoryQuantity, 0);
  });

  // Yeh test case 'supports seller-initiated requests, rejection, initiator cancellation, and expiration' functionality test karne se related hai
  it('supports seller-initiated requests, rejection, initiator cancellation, and expiration', async () => {
    const { seller, buyer } = await createSellerAndBuyer();
    const { listing, conversation } = await createDealConversation({
      seller,
      buyer,
      title: 'Deal Lifecycle Speaker',
      price: 800,
    });

    const buyerRequest = await request(app)
      .post('/api/deals')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        listingId: listing._id.toString(),
        conversationId: conversation._id.toString(),
        finalAgreedPrice: 700,
      });
    assert.equal(buyerRequest.status, 201);
    const cancelled = await request(app)
      .patch(`/api/deals/${buyerRequest.body.data.deal._id}/cancel`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({});
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.deal.status, 'CANCELLED');

    const sellerRequest = await request(app)
      .post('/api/deals')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        listingId: listing._id.toString(),
        conversationId: conversation._id.toString(),
        finalAgreedPrice: 710,
      });
    assert.equal(sellerRequest.status, 201);
    const buyerAccepted = await request(app)
      .patch(`/api/deals/${sellerRequest.body.data.deal._id}/accept`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ agreedPrice: 710 });
    assert.equal(buyerAccepted.status, 200);
    assert.equal(buyerAccepted.body.data.deal.status, 'NEGOTIATING');

    const sellerFinalConfirm = await request(app)
      .patch(`/api/deals/${sellerRequest.body.data.deal._id}/seller-confirm`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ agreedPrice: 710 });
    assert.equal(sellerFinalConfirm.status, 200);
    assert.equal(sellerFinalConfirm.body.data.deal.status, 'SELLER_CONFIRMED');

    const rejectionContext = await createDealConversation({
      seller,
      buyer,
      title: 'Rejected Deal Camera',
      price: 950,
    });
    const rejectedRequest = await request(app)
      .post('/api/deals')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        listingId: rejectionContext.listing._id.toString(),
        conversationId: rejectionContext.conversation._id.toString(),
        finalAgreedPrice: 900,
      });
    assert.equal(rejectedRequest.status, 201);
    const rejected = await request(app)
      .patch(`/api/deals/${rejectedRequest.body.data.deal._id}/reject`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ reason: 'Price is not acceptable' });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.data.deal.status, 'REJECTED');

    const expiredContext = await createDealConversation({
      seller,
      buyer,
      title: 'Expired Deal Tablet',
      price: 1200,
    });
    const expiringRequest = await request(app)
      .post('/api/deals')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        listingId: expiredContext.listing._id.toString(),
        conversationId: expiredContext.conversation._id.toString(),
        finalAgreedPrice: 1100,
      });
    assert.equal(expiringRequest.status, 201);
    await Deal.updateOne(
      { _id: expiringRequest.body.data.deal._id },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );
    const expiredAccept = await request(app)
      .patch(`/api/deals/${expiringRequest.body.data.deal._id}/accept`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ agreedPrice: 1100 });
    assert.equal(expiredAccept.status, 410);
    const expiredDeal = await Deal.findById(expiringRequest.body.data.deal._id);
    assert.equal(expiredDeal.status, 'EXPIRED');
  });

  // Yeh test case 'onboards unified USER via /api/seller/onboard without duplicating User records and bl' functionality test karne se related hai
  it('onboards unified USER via /api/seller/onboard without duplicating User records and blocks phone collision', async () => {
    const { seller, buyer } = await createSellerAndBuyer();

    const userCount = await User.countDocuments({ email: 'aarav.seller@test.in' });
    assert.equal(userCount, 1);

    const sellerDoc = await Seller.findOne({ userId: seller.user.id });
    assert.ok(sellerDoc);
    assert.equal(sellerDoc.city, 'Indore');

    const dash = await request(app)
      .get('/api/seller/dashboard')
      .set('Authorization', `Bearer ${seller.token}`);
    assert.equal(dash.status, 200);

    // Another customer cannot claim a phone number already registered to seller
    const collision = await request(app)
      .post('/api/seller/onboard')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        phone: '9826011111',
        city: 'Bhopal',
        state: 'Madhya Pradesh',
        pincode: '462001',
        acceptTerms: true,
      });
    assert.equal(collision.status, 409);
  });

  // Yeh test case 'prevents order price tampering, keeps new prepaid orders PENDING, enforces atomic cou' functionality test karne se related hai
  it('prevents order price tampering, keeps new prepaid orders PENDING, enforces atomic coupon limits, and refunds on buyer cancel when PAID', async () => {
    const { seller, buyer } = await createSellerAndBuyer();

    const listing = await Listing.create({
      sellerId: seller.user.id,
      title: 'Apple iPhone 15 128GB Black',
      category: 'Mobiles & Tablets',
      condition: 'Like New',
      priceType: 'Negotiable',
      negotiable: true,
      description: 'Mint condition box and original cable available in Indore.',
      price: 50000,
      inventoryQuantity: 2,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: 'ACTIVE',
    });

    const offerRes = await request(app)
      .post('/api/offers')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: listing._id.toString(), offeredPrice: 42000, quantity: 1 });
    assert.equal(offerRes.status, 201);
    const offerId = offerRes.body.data.offer._id;

    const acceptRes = await request(app)
      .patch(`/api/offers/${offerId}/accept`)
      .set('Authorization', `Bearer ${seller.token}`);
    assert.equal(acceptRes.status, 200);

    const couponRes = await request(app)
      .post('/api/marketing/coupons')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        code: 'ONCE2000',
        title: 'One-time flat 2000 off',
        discountType: 'FLAT',
        discountValue: 2000,
        maxUses: 1,
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
      });
    assert.equal(couponRes.status, 201);

    // Attacker tries to forge agreedPrice: 1 on order payload — server MUST ignore and use DB Offer (42000 - 2000 = 40000)
    const orderRes = await request(app)
      .post(`/api/orders/listing/${listing._id}`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        quantity: 1,
        paymentMethod: 'UPI_ESCROW',
        couponCode: 'ONCE2000',
        agreedPrice: 1,
      });
    assert.equal(orderRes.status, 201);
    const createdOrder = orderRes.body.data.order;
    assert.equal(createdOrder.itemPrice, 40000);
    assert.equal(createdOrder.totalAmount, 40000);
    assert.equal(createdOrder.paymentStatus, 'PENDING');

    // Second order trying same single-use coupon MUST fail cleanly and keep inventory = 1
    const secondTry = await request(app)
      .post(`/api/orders/listing/${listing._id}`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ quantity: 1, paymentMethod: 'COD', couponCode: 'ONCE2000' });
    assert.equal(secondTry.status, 400);

    const listingAfter = await Listing.findById(listing._id);
    assert.equal(listingAfter.inventoryQuantity, 1);

    // Mark order PAID as if settled via payment gateway, then buyer cancels -> provider refund stays pending
    await Order.updateOne({ _id: createdOrder._id }, { $set: { paymentStatus: 'PAID' } });
    const paidTx = await Transaction.findOne({ orderId: createdOrder._id, type: 'ORDER_PAYMENT' });
    paidTx.providerPaymentId = 'pay_cancel_test';
    await paidTx.save();

    const previousKeyId = env.razorpayKeyId;
    const previousKeySecret = env.razorpayKeySecret;
    const previousWebhookSecret = env.razorpayWebhookSecret;
    const previousFetch = globalThis.fetch;
    env.razorpayKeyId = 'rzp_test_key';
    env.razorpayKeySecret = 'rzp_test_secret';
    env.razorpayWebhookSecret = 'whsec_test_secret';
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ id: 'rfnd_cancel_test', status: 'processed' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    let cancelRes;
    try {
      cancelRes = await request(app)
        .post(`/api/orders/${createdOrder._id}/cancel`)
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({ reason: 'Buyer changed mind' });
    } finally {
      env.razorpayKeyId = previousKeyId;
      env.razorpayKeySecret = previousKeySecret;
      env.razorpayWebhookSecret = previousWebhookSecret;
      globalThis.fetch = previousFetch;
    }
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.order.status, 'CANCELLED');
    assert.equal(cancelRes.body.data.order.paymentStatus, 'REFUND_PENDING');

    const refundTx = await Transaction.findOne({ orderId: createdOrder._id, type: 'REFUND' });
    assert.ok(refundTx);
    assert.equal(refundTx.status, 'PENDING');
    assert.equal(refundTx.netAmount, -40000);

    env.razorpayWebhookSecret = 'whsec_test_secret';
    const refundEvent = {
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: 'rfnd_cancel_test',
            payment_id: 'pay_cancel_test',
            order_id: 'order_cancel_test',
            amount: 4000000,
          },
        },
      },
    };
    const refundRaw = JSON.stringify(refundEvent);
    const refundSignature = crypto
      .createHmac('sha256', env.razorpayWebhookSecret)
      .update(refundRaw)
      .digest('hex');
    const refundWebhook = await request(app)
      .post('/api/payments/razorpay/webhook')
      .set('x-razorpay-signature', refundSignature)
      .send(refundEvent);
    assert.equal(refundWebhook.status, 200);
    const completedOrder = await Order.findById(createdOrder._id);
    assert.equal(completedOrder.paymentStatus, 'REFUNDED');
    assert.equal(completedOrder.status, 'REFUNDED');
    env.razorpayWebhookSecret = previousWebhookSecret;

    const listingRestored = await Listing.findById(listing._id);
    assert.equal(listingRestored.inventoryQuantity, 2);
  });

  // Yeh test case 'requires complete delivery and payment details for online checkout before reserving i' functionality test karne se related hai
  it('requires complete delivery and payment details for online checkout before reserving inventory', async () => {
    const { seller, buyer } = await createSellerAndBuyer();
    const listing = await Listing.create({
      sellerId: seller.user.id,
      title: 'Sony WH-1000XM5 Headphones',
      category: 'Electronics',
      description: 'Original packaging with warranty card available in Indore.',
      price: 18000,
      inventoryQuantity: 1,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: 'ACTIVE',
    });

    const incompleteCheckout = await request(app)
      .post(`/api/orders/listing/${listing._id}`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        onlineCheckoutFlow: true,
        paymentMethod: 'RAZORPAY',
        paymentPreference: 'UPI',
      });
    assert.equal(incompleteCheckout.status, 400);
    assert.equal(await Order.countDocuments({ listingId: listing._id }), 0);

    const invalidPinCheckout = await request(app)
      .post(`/api/orders/listing/${listing._id}`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        onlineCheckoutFlow: true,
        paymentMethod: 'RAZORPAY',
        paymentPreference: 'UPI',
        fullName: 'Aarav Buyer',
        line1: '12 Vijay Nagar, Scheme 54',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pincode: '4520',
        phone: '9876543210',
      });
    assert.equal(invalidPinCheckout.status, 400);
    assert.equal((await Listing.findById(listing._id)).inventoryQuantity, 1);

    const checkout = await request(app)
      .post(`/api/orders/listing/${listing._id}`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        onlineCheckoutFlow: true,
        paymentMethod: 'RAZORPAY',
        paymentPreference: 'UPI',
        fullName: 'Aarav Buyer',
        line1: '12 Vijay Nagar, Scheme 54',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pincode: '452001',
        phone: '+91 98765-43210',
      });

    assert.equal(checkout.status, 201);
    assert.equal(checkout.body.data.order.status, 'PENDING_PAYMENT');
    assert.equal(checkout.body.data.order.paymentStatus, 'PENDING');
    assert.deepEqual(checkout.body.data.order.shippingAddress, {
      fullName: 'Aarav Buyer',
      line1: '12 Vijay Nagar, Scheme 54',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      maskedPhone: 'XXXXXXXXXX3210',
    });
    assert.equal((await Listing.findById(listing._id)).inventoryQuantity, 0);
  });

  // Yeh test case 'verifies order Razorpay HMAC signatures and idempotent raw-body webhook events' functionality test karne se related hai
  it('verifies order Razorpay HMAC signatures and idempotent raw-body webhook events', async () => {
    const { seller, buyer } = await createSellerAndBuyer();
    const listing = await Listing.create({
      sellerId: seller.user.id,
      title: 'Sony WH-1000XM5 Headphones',
      category: 'Electronics',
      description: 'Original packaging with warranty card in Indore.',
      price: 18000,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: 'ACTIVE',
    });

    const ordRes = await request(app)
      .post(`/api/orders/listing/${listing._id}`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ quantity: 1, paymentMethod: 'RAZORPAY' });
    assert.equal(ordRes.status, 201);
    const order = ordRes.body.data.order;

    // When unconfigured, initiateOrderPayment reports razorpayConfigured: false transparently
    const unconfiguredInit = await request(app)
      .post(`/api/orders/${order._id}/payment/initiate`)
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(unconfiguredInit.status, 200);
    assert.equal(unconfiguredInit.body.data.razorpayConfigured, false);

    // Simulate configured HMAC secret for verification & raw webhook tests
    const prevKey = env.razorpayKeyId;
    const prevSecret = env.razorpayKeySecret;
    const prevWebhookSecret = env.razorpayWebhookSecret;
    env.razorpayKeyId = 'rzp_test_key';
    env.razorpayKeySecret = 'rzp_test_secret_12345';
    env.razorpayWebhookSecret = 'whsec_test_secret_999';

    try {
      const tx = await Transaction.findOne({ orderId: order._id, type: 'ORDER_PAYMENT' });
      tx.providerOrderId = 'order_rzp_1001';
      await tx.save();

      // Reject forged client HMAC signature
      const badVerify = await request(app)
        .post(`/api/orders/${order._id}/payment/verify`)
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          razorpayOrderId: 'order_rzp_1001',
          razorpayPaymentId: 'pay_rzp_1001',
          razorpaySignature: '0'.repeat(64),
        });
      assert.equal(badVerify.status, 400);

      // Valid client HMAC signature marks order PAID
      const validHmac = crypto
        .createHmac('sha256', env.razorpayKeySecret)
        .update('order_rzp_1001|pay_rzp_1001')
        .digest('hex');

      const goodVerify = await request(app)
        .post(`/api/orders/${order._id}/payment/verify`)
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          razorpayOrderId: 'order_rzp_1001',
          razorpayPaymentId: 'pay_rzp_1001',
          razorpaySignature: validHmac,
        });
      assert.equal(goodVerify.status, 200);
      assert.equal(goodVerify.body.data.order.paymentStatus, 'PAID');

      // Second order verified via raw-body Razorpay webhook (invalid sig -> 401; valid sig -> 200 idempotent)
      const listing2 = await Listing.create({
        sellerId: seller.user.id,
        title: 'Keychron K2 Keyboard',
        category: 'Electronics',
        description: 'Hot-swappable mechanical keyboard lightly used.',
        price: 6000,
        location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
        status: 'ACTIVE',
      });
      const ord2 = (
        await request(app)
          .post(`/api/orders/listing/${listing2._id}`)
          .set('Authorization', `Bearer ${buyer.token}`)
          .send({ quantity: 1, paymentMethod: 'RAZORPAY' })
      ).body.data.order;
      await Transaction.updateOne(
        { orderId: ord2._id, type: 'ORDER_PAYMENT' },
        { $set: { providerOrderId: 'order_rzp_2002' } }
      );

      const whPayload = JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_rzp_2002', order_id: 'order_rzp_2002' } } },
      });

      const badWebhook = await request(app)
        .post('/api/payments/razorpay/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', 'deadbeef'.repeat(8))
        .send(whPayload);
      assert.equal(badWebhook.status, 401);

      const goodWhSig = crypto
        .createHmac('sha256', env.razorpayWebhookSecret)
        .update(whPayload)
        .digest('hex');

      const whRes1 = await request(app)
        .post('/api/payments/razorpay/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', goodWhSig)
        .send(whPayload);
      assert.equal(whRes1.status, 200);
      assert.equal(whRes1.body.data.processed, true);

      const ord2After = await Order.findById(ord2._id);
      assert.equal(ord2After.paymentStatus, 'PAID');

      // Replay must succeed idempotently
      const whRes2 = await request(app)
        .post('/api/payments/razorpay/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', goodWhSig)
        .send(whPayload);
      assert.equal(whRes2.status, 200);
      assert.equal(whRes2.body.data.idempotent, true);
    } finally {
      env.razorpayKeyId = prevKey;
      env.razorpayKeySecret = prevSecret;
      env.razorpayWebhookSecret = prevWebhookSecret;
    }
  });

  // Yeh test case 'requires Admin finance approval for seller payouts, enforces granular Admin RBAC, and' functionality test karne se related hai
  it('requires Admin finance approval for seller payouts, enforces granular Admin RBAC, and keeps AuditLogs immutable', async () => {
    const { seller, buyer, superAdmin } = await createSellerAndBuyer();

    // Seed completed order earnings for seller
    const listing = await Listing.create({
      sellerId: seller.user.id,
      title: 'Nintendo Switch OLED',
      category: 'Gaming',
      description: 'Dock + joycons in box, mint condition in Indore.',
      price: 20000,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: 'ACTIVE',
    });
    const order = await Order.create({
      orderNumber: 'SW-PAY-1001',
      listingId: listing._id,
      sellerId: seller.user.id,
      buyerId: buyer.user.id,
      quantity: 1,
      itemPrice: 20000,
      totalAmount: 20000,
      platformFee: 400,
      netSellerAmount: 19600,
      status: 'DELIVERED',
      paymentStatus: 'PAID',
      paymentMethod: 'UPI_ESCROW',
    });
    await Transaction.create({
      sellerId: seller.user.id,
      orderId: order._id,
      type: 'ORDER_PAYMENT',
      grossAmount: 20000,
      platformFee: 400,
      netAmount: 19600,
      status: 'COMPLETED',
      provider: 'PLATFORM',
      reference: order.orderNumber,
    });

    // Save payout details & request payout -> MUST stay PENDING until admin approves
    await request(app)
      .put('/api/seller/profile')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ bankDetails: { accountHolderName: 'Aarav Seller', upiId: 'aarav@okicici' } });

    const payoutRes = await request(app)
      .post('/api/payments/payout-request')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ amount: 5000, method: 'UPI' });
    assert.equal(payoutRes.status, 201, JSON.stringify(payoutRes.body));
    assert.equal(payoutRes.body.data.payout.status, 'PENDING');
    const payoutTxId = payoutRes.body.data.payout._id;

    // Create a Read-Only Analyst admin -> MUST get 403 on write finance/refund/suspend actions
    const analystRes = await request(app)
      .post('/api/super-admin/admins')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({
        name: 'Analyst Admin',
        email: 'analyst@swayysl.in',
        password: 'Password123',
        roleTitle: 'Read-only Analyst',
        permissions: ['READ_ONLY', 'VIEW_ANALYTICS'],
      });
    assert.equal(analystRes.status, 201, JSON.stringify(analystRes.body));
    const analystToken = (
      await request(app).post('/api/auth/login').send({
        email: 'analyst@swayysl.in',
        password: 'Password123',
      })
    ).body.data.accessToken;

    const deniedPayout = await request(app)
      .patch(`/api/admin/payouts/${payoutTxId}`)
      .set('Authorization', `Bearer ${analystToken}`)
      .send({ decision: 'APPROVE' });
    assert.equal(deniedPayout.status, 403);

    const deniedRefund = await request(app)
      .post(`/api/admin/orders/${order._id}/refund`)
      .set('Authorization', `Bearer ${analystToken}`)
      .send({ reason: 'Not allowed' });
    assert.equal(deniedRefund.status, 403);

    // Super Admin approves payout once; re-approving returns 404 (not PENDING)
    const approveRes = await request(app)
      .patch(`/api/admin/payouts/${payoutTxId}`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ decision: 'APPROVE' });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.transaction.status, 'COMPLETED');

    const replayApprove = await request(app)
      .patch(`/api/admin/payouts/${payoutTxId}`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ decision: 'APPROVE' });
    assert.equal(replayApprove.status, 404);

    // Admin initiates a provider refund once -> second refund is blocked while pending
    const adminPaymentTx = await Transaction.findOne({
      orderId: order._id,
      type: 'ORDER_PAYMENT',
    });
    adminPaymentTx.providerPaymentId = 'pay_admin_refund_test';
    await adminPaymentTx.save();
    const previousKeyId = env.razorpayKeyId;
    const previousKeySecret = env.razorpayKeySecret;
    const previousWebhookSecret = env.razorpayWebhookSecret;
    const previousFetch = globalThis.fetch;
    env.razorpayKeyId = 'rzp_test_key';
    env.razorpayKeySecret = 'rzp_test_secret';
    env.razorpayWebhookSecret = 'whsec_test_secret';
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ id: 'rfnd_admin_test', status: 'processed' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    let refund1;
    try {
      refund1 = await request(app)
        .post(`/api/admin/orders/${order._id}/refund`)
        .set('Authorization', `Bearer ${superAdmin.token}`)
        .send({ reason: 'Verified buyer dispute' });
    } finally {
      env.razorpayKeyId = previousKeyId;
      env.razorpayKeySecret = previousKeySecret;
      env.razorpayWebhookSecret = previousWebhookSecret;
      globalThis.fetch = previousFetch;
    }
    assert.equal(refund1.status, 200);
    assert.equal(refund1.body.data.order.paymentStatus, 'REFUND_PENDING');
    assert.equal(refund1.body.data.refund.status, 'PENDING');

    const refund2 = await request(app)
      .post(`/api/admin/orders/${order._id}/refund`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ reason: 'Duplicate attempt' });
    assert.equal(refund2.status, 409);

    const adminRefundEvent = {
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: 'rfnd_admin_test',
            payment_id: 'pay_admin_refund_test',
            order_id: 'order_admin_test',
            amount: 2000000,
          },
        },
      },
    };
    const adminRefundRaw = JSON.stringify(adminRefundEvent);
    const adminRefundSignature = crypto
      .createHmac('sha256', 'whsec_test_secret')
      .update(adminRefundRaw)
      .digest('hex');
    env.razorpayWebhookSecret = 'whsec_test_secret';
    const adminRefundWebhook = await request(app)
      .post('/api/payments/razorpay/webhook')
      .set('x-razorpay-signature', adminRefundSignature)
      .send(adminRefundEvent);
    assert.equal(adminRefundWebhook.status, 200);
    const refundedOrder = await Order.findById(order._id);
    assert.equal(refundedOrder.paymentStatus, 'REFUNDED');
    env.razorpayWebhookSecret = previousWebhookSecret;

    // Immutable AuditLog blocks updates cleanly
    const logDoc = await recordAuditLog({
      actorId: superAdmin.user.id,
      actorRole: 'SUPER_ADMIN',
      action: 'TEST_IMMUTABILITY_CHECK',
      entityType: 'Order',
      entityId: order._id,
    });
    await assert.rejects(
      async () => AuditLog.updateOne({ _id: logDoc._id }, { $set: { action: 'TAMPERED' } }),
      /immutable/i
    );
  });

  // Yeh test case 'hides suspended sellers and expired listings from public discovery and enforces bidir' functionality test karne se related hai
  it('hides suspended sellers and expired listings from public discovery and enforces bidirectional chat blocks', async () => {
    const { seller, buyer, superAdmin } = await createSellerAndBuyer();

    const validListing = await Listing.create({
      sellerId: seller.user.id,
      title: 'Canon EOS R50 Camera',
      category: 'Electronics',
      description: 'Clean mirrorless camera kit in Indore.',
      price: 55000,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() + 86400000),
    });

    const expiredListing = await Listing.create({
      sellerId: seller.user.id,
      title: 'Expired Nikon DSLR',
      category: 'Electronics',
      description: 'Should never show publicly because expiresAt is in the past.',
      price: 22000,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() - 86400000),
    });

    const pubList = await request(app).get('/api/listings/public');
    assert.equal(pubList.status, 200);
    const pubIds = pubList.body.data.items.map((l) => l._id);
    assert.ok(pubIds.includes(validListing._id.toString()));
    assert.ok(!pubIds.includes(expiredListing._id.toString()));

    const expDetail = await request(app).get(`/api/listings/${expiredListing._id}`);
    assert.equal(expDetail.status, 404);

    // Buyer blocks seller directly on User.blockedUsers -> chat must return 403
    await User.updateOne({ _id: buyer.user.id }, { $addToSet: { blockedUsers: seller.user.id } });
    const blockedChat = await request(app)
      .post('/api/messages')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: validListing._id.toString(), text: 'Hi, available?' });
    assert.equal(blockedChat.status, 403);

    // Suspend seller -> hides even valid active listings from public feeds & detail view
    const suspendRes = await request(app)
      .patch(`/api/admin/sellers/${seller.user.id}/suspend`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ suspended: true, reason: 'Policy check' });
    assert.equal(suspendRes.status, 200);

    const afterSuspendList = await request(app).get('/api/listings/public');
    assert.equal(afterSuspendList.body.data.items.length, 0);

    const afterSuspendDetail = await request(app).get(`/api/listings/${validListing._id}`);
    assert.equal(afterSuspendDetail.status, 404);
  });

  // Yeh test case 'enforces authorized Socket.IO sellerTenant:join rooms and disconnects active sockets ' functionality test karne se related hai
  it('enforces authorized Socket.IO sellerTenant:join rooms and disconnects active sockets upon logout', async () => {
    const { seller, buyer } = await createSellerAndBuyer();

    const buyerSock = ioClient(serverUrl, {
      auth: { token: buyer.token },
      transports: ['websocket'],
    });
    const sellerSock = ioClient(serverUrl, {
      auth: { token: seller.token },
      transports: ['websocket'],
    });

    try {
      await Promise.all([
        new Promise((res) => buyerSock.on('connect', res)),
        new Promise((res) => sellerSock.on('connect', res)),
      ]);

      // Buyer cannot join seller's tenant room
      const unauthorizedJoin = await new Promise((resolve) => {
        buyerSock.emit('sellerTenant:join', seller.user.id, resolve);
      });
      assert.equal(unauthorizedJoin.ok, false);

      // Seller owner CAN join their own tenant room
      const authorizedJoin = await new Promise((resolve) => {
        sellerSock.emit('sellerTenant:join', seller.user.id, resolve);
      });
      assert.equal(authorizedJoin.ok, true);

      // Logout immediately disconnects seller's active sockets
      const disconnectedPromise = new Promise((resolve) => {
        sellerSock.on('disconnect', (reason) => resolve(reason));
      });
      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${seller.token}`);
      assert.equal(logoutRes.status, 200);

      const reason = await disconnectedPromise;
      assert.ok(reason);
    } finally {
      buyerSock.disconnect();
      sellerSock.disconnect();
    }
  });

  // Yeh test case 'recovers stale locked ScheduledJobs, runs DAILY saved-search digests without duplicat' functionality test karne se related hai
  it('recovers stale locked ScheduledJobs, runs DAILY saved-search digests without duplicates, and parses multilingual voice search queries', async () => {
    const { seller, buyer } = await createSellerAndBuyer();

    const listing = await Listing.create({
      sellerId: seller.user.id,
      title: 'Samsung Galaxy S23 256GB Indore',
      category: 'Mobiles & Tablets',
      condition: 'Good',
      description: 'Second hand Galaxy S23 5G under warranty in Indore.',
      price: 18500,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() + 30 * 86400000),
    });

    const expiringListing = await Listing.create({
      sellerId: seller.user.id,
      title: 'Old OnePlus 8 Indore',
      category: 'Mobiles & Tablets',
      condition: 'Fair',
      description: 'Older phone due for scheduled expiration cleanup.',
      price: 11000,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() + 86400000),
    });

    // Simulate a worker crash: RUNNING job whose lockedAt is 10 minutes old (> 5 min stale threshold)
    const staleJob = await ScheduledJob.create({
      jobType: 'EXPIRE_LISTING',
      entityType: 'Listing',
      entityId: expiringListing._id,
      runAt: new Date(Date.now() - 60000),
      status: 'RUNNING',
      lockedAt: new Date(Date.now() - 10 * 60 * 1000),
      lockedBy: 'crashed-worker',
    });

    // Save a DAILY search matching Galaxy / Mobiles & Tablets under 20k in Indore
    const savedSearchRes = await request(app)
      .post('/api/saved-searches')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        name: 'Indore Mobiles under 20k',
        query: 'Galaxy',
        category: 'Mobiles & Tablets',
        city: 'Indore',
        maxPrice: 20000,
        frequency: 'DAILY',
        alertsEnabled: true,
      });
    assert.equal(savedSearchRes.status, 201);

    // Run job sweep as of 2 days from now -> stale job recovered & DAILY digest fires once
    const futureNow = new Date(Date.now() + 2 * 86400000);
    await runDueJobs(futureNow);

    const recoveredJob = await ScheduledJob.findById(staleJob._id);
    assert.equal(recoveredJob.status, 'COMPLETED');

    const digests1 = await Notification.find({ userId: buyer.user.id, type: 'SAVED_SEARCH_MATCH' });
    assert.equal(digests1.length, 1);

    // Running immediately again within the 24h window must NOT send a duplicate digest
    await runDueJobs(futureNow);
    const digests2 = await Notification.find({ userId: buyer.user.id, type: 'SAVED_SEARCH_MATCH' });
    assert.equal(digests2.length, 1);

    const voiceRes = await request(app)
      .post('/api/listings/voice-parse')
      .send({ transcript: 'Mujhe 20000 ke andar second hand mobile Indore me chahiye' });
    assert.equal(voiceRes.status, 200);
    assert.equal(voiceRes.body.data.filters.category, 'Mobiles & Tablets');
    assert.equal(voiceRes.body.data.filters.city, 'Indore');
    assert.equal(voiceRes.body.data.filters.maxPrice, '20000');
    assert.equal(voiceRes.body.data.filters.condition, 'Good');
    assert.equal(voiceRes.body.data.capabilities.ruleBasedMultilingualSearch, true);
    assert.equal(voiceRes.body.data.capabilities.aiConfigured, false);
    assert.ok(voiceRes.body.data.results.some((r) => r._id === listing._id.toString()));
  });

  // Yeh test case 'serves unified /api/catalog and ultra-fast RAM X-Cache HIT with immediate mutation in' functionality test karne se related hai
  it('serves unified /api/catalog and ultra-fast RAM X-Cache HIT with immediate mutation invalidation', async () => {
    const { seller, superAdmin } = await createSellerAndBuyer();

    const catalogRes = await request(app).get('/api/catalog');
    assert.equal(catalogRes.status, 200);
    assert.ok(catalogRes.body.totalModules >= 24);
    assert.ok(catalogRes.body.totalEndpoints >= 100);
    const expectedEndpoints = SWAYYSL_BACKEND_API_CATALOG.flatMap((entry) =>
      entry.endpoints.map((endpoint) => `${entry.prefix}:${endpoint}`)
    );
    const returnedEndpoints = catalogRes.body.modules.flatMap((entry) =>
      entry.endpoints.map((endpoint) => `${entry.prefix.replace('/api', '')}:${endpoint}`)
    );
    assert.equal(catalogRes.body.totalEndpoints, expectedEndpoints.length);
    assert.deepEqual(returnedEndpoints, expectedEndpoints);

    const hit1 = await request(app).get('/api/listings/public');
    assert.equal(hit1.status, 200);
    assert.equal(hit1.headers['x-cache'], 'MISS');
    assert.equal(hit1.body.data.items.length, 0);

    const hit2 = await request(app).get('/api/listings/public');
    assert.equal(hit2.status, 200);
    assert.equal(hit2.headers['x-cache'], 'HIT');

    // Creating + moderating a listing must invalidate cached public reads cleanly
    const created = await Listing.create({
      sellerId: seller.user.id,
      title: 'Fast Cached Macbook Air M2',
      category: 'Computers & Laptops',
      condition: 'Like New',
      description: 'Ultra clean M2 Macbook Air ready for fast API invalidation verification.',
      price: 72000,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: 'PENDING_APPROVAL',
    });
    const modRes = await request(app)
      .patch(`/api/admin/listings/${created._id}/moderate`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ decision: 'APPROVE' });
    assert.equal(modRes.status, 200);

    const afterMutation = await request(app).get('/api/listings/public');
    assert.equal(afterMutation.status, 200);
    assert.equal(afterMutation.headers['x-cache'], 'MISS');
    assert.equal(afterMutation.body.data.items.length, 1);

    const statsRes = await request(app).get('/api/cache-stats');
    assert.equal(statsRes.status, 200);
    assert.ok(statsRes.body.cache.hits >= 1);
  });

  // Yeh test case 'enforces PriceAlert isolation, triggers price drop alerts, manages default addresses,' functionality test karne se related hai
  it('enforces PriceAlert isolation, triggers price drop alerts, manages default addresses, and recalculates review ratings on edit/delete', async () => {
    const { seller, buyer } = await createSellerAndBuyer();
    const otherUser = await registerCustomerUser({
      name: 'Other Customer',
      email: 'other.cust@test.in',
      phone: '9826033333',
    });

    const listing = await Listing.create({
      sellerId: seller.user.id,
      title: 'Sony WH-1000XM5 Headphones',
      category: 'Electronics & Appliances',
      condition: 'Like New',
      priceType: 'Negotiable',
      negotiable: true,
      description: 'Mint Sony XM5 wireless noise cancelling headphones with carrying case.',
      price: 22000,
      inventoryQuantity: 1,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: 'ACTIVE',
    });

    // 1. PriceAlert create + cross-user isolation + automatic price drop notification
    const createAlert = await request(app)
      .post('/api/customer/price-alerts')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ listingId: listing._id.toString(), targetPrice: 19000 });
    assert.equal(createAlert.status, 201);
    const alertId = createAlert.body.data.alert._id;

    const hijackPatch = await request(app)
      .patch(`/api/customer/price-alerts/${alertId}`)
      .set('Authorization', `Bearer ${otherUser.token}`)
      .send({ targetPrice: 15000 });
    assert.equal(hijackPatch.status, 404);

    const hijackDelete = await request(app)
      .delete(`/api/customer/price-alerts/${alertId}`)
      .set('Authorization', `Bearer ${otherUser.token}`);
    assert.equal(hijackDelete.status, 404);

    const lowerPriceRes = await request(app)
      .put(`/api/listings/${listing._id}`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ price: 18500 });
    assert.equal(lowerPriceRes.status, 200);

    const dropNotif = await Notification.findOne({
      userId: buyer.user.id,
      type: 'PRICE_DROP',
    });
    assert.ok(dropNotif);

    const triggeredAlert = await PriceAlert.findById(alertId);
    assert.ok(triggeredAlert.triggeredAt);
    assert.equal(triggeredAlert.triggeredPrice, 18500);

    // 2. Saved Address editing & single isDefault exclusivity
    const addr1Res = await request(app)
      .post('/api/customer/addresses')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        label: 'Home',
        fullName: 'Meera Buyer',
        line1: '101 Vijay Nagar',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pincode: '452010',
        phone: '9826022222',
        isDefault: true,
      });
    assert.equal(addr1Res.status, 201);
    const addr1Id = addr1Res.body.data.savedAddresses[0]._id;

    const addr2Res = await request(app)
      .post('/api/customer/addresses')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        label: 'Office',
        fullName: 'Meera Office',
        line1: '22 Palasia Square',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pincode: '452001',
        phone: '9826022222',
        isDefault: false,
      });
    assert.equal(addr2Res.status, 201);
    const addr2Id = addr2Res.body.data.savedAddresses[1]._id;

    const editAddrRes = await request(app)
      .patch(`/api/customer/addresses/${addr2Id}`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ city: 'Bhopal', isDefault: true });
    assert.equal(editAddrRes.status, 200);
    const updatedAddrs = editAddrRes.body.data.savedAddresses;
    const updatedFirst = updatedAddrs.find((a) => a._id === addr1Id);
    const updatedSecond = updatedAddrs.find((a) => a._id === addr2Id);
    assert.equal(updatedFirst.isDefault, false);
    assert.equal(updatedSecond.isDefault, true);
    assert.equal(updatedSecond.city, 'Bhopal');

    // 3. Verified Buyer Review lifecycle (eligibleToReview -> POST -> PATCH -> DELETE + rating sync)
    await Offer.create({
      listingId: listing._id,
      sellerId: seller.user.id,
      buyerId: buyer.user.id,
      originalListingPrice: 22000,
      offeredPrice: 18000,
      status: 'ACCEPTED',
      expiresAt: new Date(Date.now() + 86400000),
    });

    const myRevBefore = await request(app)
      .get('/api/reviews/my')
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(myRevBefore.status, 200);
    assert.equal(myRevBefore.body.data.eligibleToReview.length, 1);

    const createRev = await request(app)
      .post('/api/reviews')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        sellerId: seller.user.id,
        listingId: listing._id.toString(),
        rating: 5,
        title: 'Great headphones',
        comment: 'Genuine product with quick seller handover.',
      });
    assert.equal(createRev.status, 201);
    assert.equal(createRev.body.data.ratingAverage, 5);
    assert.equal(createRev.body.data.ratingCount, 1);
    const reviewId = createRev.body.data.review._id;

    const hijackRev = await request(app)
      .patch(`/api/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${otherUser.token}`)
      .send({ rating: 1 });
    assert.equal(hijackRev.status, 404);

    const updateRev = await request(app)
      .patch(`/api/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ rating: 3, comment: 'Updated comment after extended testing.' });
    assert.equal(updateRev.status, 200);
    assert.equal(updateRev.body.data.ratingAverage, 3);

    const sellerDocAfterEdit = await Seller.findOne({ userId: seller.user.id });
    assert.equal(sellerDocAfterEdit.ratingAverage, 3);
    assert.equal(sellerDocAfterEdit.ratingCount, 1);

    const deleteRev = await request(app)
      .delete(`/api/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(deleteRev.status, 200);
    assert.equal(deleteRev.body.data.ratingAverage, 0);
    assert.equal(deleteRev.body.data.ratingCount, 0);

    // 4. Accurate Buyer Dashboard summary KPIs
    const favRes = await request(app)
      .post(`/api/listings/${listing._id}/favourite`)
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(favRes.status, 200);

    const buyerDash = await request(app)
      .get('/api/users/buyer-dashboard')
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(buyerDash.status, 200);
    assert.equal(buyerDash.body.data.summary.favouritesCount, 1);
    assert.equal(buyerDash.body.data.summary.priceAlertsCount, 1);
    assert.ok(buyerDash.body.data.summary.unreadNotificationsCount >= 1);
    assert.equal(buyerDash.body.data.summary.offersCount, 1);
  });

  // Yeh test case 'supports Render/Vercel CORS, proxy trust, health probes, and cross-site cookie parity' functionality test karne se related hai
  it('supports Render/Vercel CORS, proxy trust, health probes, and cross-site cookie parity', async () => {
    assert.equal(app.get('trust proxy'), 1);

    const rootRes = await request(app).get('/');
    assert.equal(rootRes.status, 200);
    assert.equal(rootRes.body.success, true);

    const healthzRes = await request(app).get('/healthz');
    assert.equal(healthzRes.status, 200);
    assert.equal(healthzRes.body.status, 'ok');

    const apiHealthRes = await request(app).get('/api/health');
    assert.equal(apiHealthRes.status, 200);
    assert.equal(apiHealthRes.body.status, 'ok');

    const prevFrontendUrls = process.env.FRONTEND_URLS;
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      const { getAllowedOrigins } = await import('../src/config/cors.js');

      // Localhost dev origins remain allowed when not in production
      const devOrigins = getAllowedOrigins();
      assert.ok(devOrigins.includes('http://localhost:5173'));

      // Wildcard '*' must be stripped when credentials: true is enabled
      process.env.FRONTEND_URLS = '*,https://sway-ysl.vercel.app';
      process.env.NODE_ENV = 'production';
      assert.ok(!getAllowedOrigins().includes('*'));
      assert.ok(getAllowedOrigins().includes('https://sway-ysl.vercel.app'));

      // OPTIONS preflight on /api/users/buyer-dashboard with authorization + x-skip-cache must succeed cleanly
      const preflightRes = await request(app)
        .options('/api/users/buyer-dashboard?full=1&city=Indore')
        .set('Origin', 'https://sway-ysl.vercel.app')
        .set('Access-Control-Request-Method', 'GET')
        .set('Access-Control-Request-Headers', 'authorization,x-skip-cache,x-seller-tenant');
      assert.equal(preflightRes.status, 204);
      assert.equal(preflightRes.headers['access-control-allow-origin'], 'https://sway-ysl.vercel.app');
      assert.equal(preflightRes.headers['access-control-allow-credentials'], 'true');
      const allowHeaders = String(preflightRes.headers['access-control-allow-headers'] || '').toLowerCase();
      assert.ok(allowHeaders.includes('x-skip-cache'));
      assert.ok(allowHeaders.includes('authorization'));
      assert.ok(allowHeaders.includes('x-seller-tenant'));
      assert.ok(allowHeaders.includes('content-type'));

      // Disallowed preflight origin must still be rejected
      const blockedPreflightRes = await request(app)
        .options('/api/users/buyer-dashboard?full=1&city=Indore')
        .set('Origin', 'https://evil-site.example.com')
        .set('Access-Control-Request-Method', 'GET')
        .set('Access-Control-Request-Headers', 'authorization,x-skip-cache');
      assert.equal(blockedPreflightRes.status, 403);

      // Authenticated buyer-dashboard request with x-skip-cache from Vercel origin works end-to-end
      const buyerCorsAuth = await registerCustomerUser({
        name: 'Cors Buyer',
        email: 'cors.buyer@example.com',
        phone: '9826099112',
      });
      const buyerDashCorsRes = await request(app)
        .get('/api/users/buyer-dashboard?full=1&city=Indore')
        .set('Origin', 'https://sway-ysl.vercel.app')
        .set('Authorization', `Bearer ${buyerCorsAuth.token}`)
        .set('x-skip-cache', '1');
      assert.equal(buyerDashCorsRes.status, 200);
      assert.equal(buyerDashCorsRes.headers['access-control-allow-origin'], 'https://sway-ysl.vercel.app');
      assert.equal(buyerDashCorsRes.headers['access-control-allow-credentials'], 'true');

      const allowedRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://sway-ysl.vercel.app');
      assert.equal(allowedRes.status, 200);
      assert.equal(allowedRes.headers['access-control-allow-origin'], 'https://sway-ysl.vercel.app');
      assert.equal(allowedRes.headers['access-control-allow-credentials'], 'true');

      const previewRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://sway-ysl-git-main.vercel.app');
      assert.equal(previewRes.status, 200);
      assert.equal(
        previewRes.headers['access-control-allow-origin'],
        'https://sway-ysl-git-main.vercel.app'
      );

      const blockedRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://evil-site.example.com');
      assert.equal(blockedRes.status, 403);

      const setCalls = [];
      const clearCalls = [];
      const mockRes = {
        // Yeh property function 'cookie' (productionReadiness module) execute karne se related hai
        cookie: (name, val, opts) => setCalls.push({ name, val, opts }),
        // Yeh property function 'clear cookie' (productionReadiness module) execute karne se related hai
        clearCookie: (name, opts) => clearCalls.push({ name, opts }),
      };
      setRefreshCookie(mockRes, 'tok_prod', { rememberMe: false });
      clearRefreshCookie(mockRes);
      assert.equal(setCalls[0].opts.sameSite, 'none');
      assert.equal(setCalls[0].opts.secure, true);
      assert.equal(clearCalls[0].opts.sameSite, 'none');
      assert.equal(clearCalls[0].opts.secure, true);
      assert.equal(clearCalls[0].opts.path, '/api/auth');
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevFrontendUrls === undefined) delete process.env.FRONTEND_URLS;
      else process.env.FRONTEND_URLS = prevFrontendUrls;
    }
  });
});
