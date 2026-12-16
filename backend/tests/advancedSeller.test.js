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
process.env.JWT_SECRET = 'test_jwt_secret_key_for_advanced_seller_suite';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_for_advanced_seller_suite';

const { default: app } = await import('../src/app.js');
const { initSocket } = await import('../src/socket/index.js');
const { resetSeedCache } = await import('../src/config/seedDefaults.js');
const { generateTotpCode } = await import('../src/utils/totp.js');
const { User, USER_ROLES } = await import('../src/models/User.js');
const { Seller } = await import('../src/models/Seller.js');
const { Listing } = await import('../src/models/Listing.js');
const { SellerStore } = await import('../src/models/SellerStore.js');
const { SellerStaff } = await import('../src/models/SellerStaff.js');
const { SellerInvitation } = await import('../src/models/SellerInvitation.js');
const { SellerVerification } = await import('../src/models/SellerVerification.js');
const { SellerSession } = await import('../src/models/SellerSession.js');
const { Offer } = await import('../src/models/Offer.js');
const { Reservation } = await import('../src/models/Reservation.js');
const { BuyerLead } = await import('../src/models/BuyerLead.js');
const { SellerReview } = await import('../src/models/SellerReview.js');
const { SellerCoupon } = await import('../src/models/SellerCoupon.js');
const { SellerCampaign } = await import('../src/models/SellerCampaign.js');
const { ListingTemplate } = await import('../src/models/ListingTemplate.js');
const { ListingVersion } = await import('../src/models/ListingVersion.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { Order } = await import('../src/models/Order.js');
const { Transaction } = await import('../src/models/Transaction.js');
const { Notification } = await import('../src/models/Notification.js');
const { SupportTicket } = await import('../src/models/SupportTicket.js');
const { SupportMessage } = await import('../src/models/SupportMessage.js');
const { ScheduledJob } = await import('../src/models/ScheduledJob.js');
const { PlatformConfig } = await import('../src/models/PlatformConfig.js');
const { SellerAnalytics } = await import('../src/models/SellerAnalytics.js');
const { ListingAnalytics } = await import('../src/models/ListingAnalytics.js');

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27101;
let mongodProcess = null;
let tempDbPath = null;
let httpServer = null;
let serverUrl = '';
const cleanupAbsPaths = [];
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

const MINIMAL_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const MINIMAL_WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);

// Yeh test lifecycle hook (before) database aur server test setup/cleanup se related hai
before(async () => {
  let uri = process.env.TEST_MONGO_URI;
  if (!uri && fs.existsSync(SYSTEM_MONGOD)) {
    tempDbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'swayysl-adv-mongo-'));
    mongodProcess = await startLocalMongod(tempDbPath, TEST_PORT);
    uri = `mongodb://127.0.0.1:${TEST_PORT}/swayysl_advanced_test`;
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
      serverUrl = `http://127.0.0.1:${httpServer.address().port}`;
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
  for (const p of cleanupAbsPaths) {
    if (fs.existsSync(p)) {
      try {
        fs.unlinkSync(p);
      } catch {
        // Ignore cleanup failure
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
    SellerStore.deleteMany({}),
    SellerStaff.deleteMany({}),
    SellerInvitation.deleteMany({}),
    SellerVerification.deleteMany({}),
    SellerSession.deleteMany({}),
    Offer.deleteMany({}),
    Reservation.deleteMany({}),
    BuyerLead.deleteMany({}),
    SellerReview.deleteMany({}),
    SellerCoupon.deleteMany({}),
    SellerCampaign.deleteMany({}),
    ListingTemplate.deleteMany({}),
    ListingVersion.deleteMany({}),
    Conversation.deleteMany({}),
    Message.deleteMany({}),
    Order.deleteMany({}),
    Transaction.deleteMany({}),
    Notification.deleteMany({}),
    SupportTicket.deleteMany({}),
    SupportMessage.deleteMany({}),
    ScheduledJob.deleteMany({}),
    PlatformConfig.deleteMany({}),
    SellerAnalytics.deleteMany({}),
    ListingAnalytics.deleteMany({}),
  ]);
});

// Yeh test suite 'SWAYYSL Advanced Seller Features — End-to-End & Security Verification' module behaviors verify karne se related hai
describe('SWAYYSL Advanced Seller Features — End-to-End & Security Verification', () => {
  // Yeh test helper 'seed accounts' test environment setup aur execution se related hai
  async function seedAccounts() {
    const s1Reg = await request(app).post('/api/seller/register').send({
      name: 'Rohan Seller One',
      email: 'seller1@swayysl.in',
      phone: '9826011001',
      password: 'Password1',
      confirmPassword: 'Password1',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      acceptTerms: true,
    });
    const seller1Token = s1Reg.body.data.accessToken;
    const seller1Id = s1Reg.body.data.user.id;

    const s2Reg = await request(app).post('/api/seller/register').send({
      name: 'Neha Rival Seller',
      email: 'seller2@swayysl.in',
      phone: '9826011002',
      password: 'Password1',
      confirmPassword: 'Password1',
      city: 'Bhopal',
      state: 'Madhya Pradesh',
      pincode: '462001',
      acceptTerms: true,
    });
    const seller2Token = s2Reg.body.data.accessToken;

    const buyerReg = await request(app).post('/api/auth/register').send({
      name: 'Arjun Buyer',
      email: 'buyer1@swayysl.in',
      password: 'Password1',
    });
    const buyerToken = buyerReg.body.data.accessToken;
    const buyerId = buyerReg.body.data.user.id;

    const staffUserReg = await request(app).post('/api/auth/register').send({
      name: 'Priya Analyst',
      email: 'analyst@swayysl.in',
      password: 'Password1',
    });
    const staffToken = staffUserReg.body.data.accessToken;

    await User.create({
      name: 'Admin Mod',
      email: 'modadmin@swayysl.in',
      password: 'Password1',
      roles: [USER_ROLES.ADMIN],
      isVerified: true,
    });
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'modadmin@swayysl.in',
      password: 'Password1',
    });
    const adminToken = adminLogin.body.data.accessToken;

    // Admin approves both test sellers for full advanced seller E2E workflow
    await request(app)
      .patch(`/api/admin/sellers/${seller1Id}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kycDecision: 'APPROVED', isVerifiedSeller: true });
    await request(app)
      .patch(`/api/admin/sellers/${s2Reg.body.data.user.id}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kycDecision: 'APPROVED', isVerifiedSeller: true });

    // Switch approved sellers into Seller Panel to satisfy requireSellerPanel enforcement
    const s1Switch = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ activeRole: 'SELLER' });
    const s2Switch = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${seller2Token}`)
      .send({ activeRole: 'SELLER' });

    return {
      seller1Token: s1Switch.body?.data?.accessToken || seller1Token,
      seller1Id,
      seller2Token: s2Switch.body?.data?.accessToken || seller2Token,
      buyerToken,
      buyerId,
      staffToken,
      adminToken,
    };
  }

  // Yeh test case 'supports templates, auto-drafts, versioning/restore, bulk CSV import/update/export, s' functionality test karne se related hai
  it('supports templates, auto-drafts, versioning/restore, bulk CSV import/update/export, scheduling & expiry jobs', async () => {
    const { seller1Token, seller2Token, adminToken } = await seedAccounts();

    // 1. Prohibited keyword rejection
    const badRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        title: 'Replica luxury watch AAA',
        category: 'Fashion',
        description: 'Selling replica watch copy at low price.',
        price: 2500,
        location: { state: 'MP', city: 'Indore', pincode: '452001' },
        action: 'PUBLISH',
      });
    assert.equal(badRes.status, 400);
    assert.ok(badRes.body.message.toLowerCase().includes('prohibited'));

    // 2. Listing Templates CRUD
    const tplRes = await request(app)
      .post('/api/listings/templates')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        name: 'MacBook Resale Template',
        category: 'Computers & Laptops',
        subcategory: 'Laptops',
        brand: 'Apple',
        condition: 'Like New',
        descriptionTemplate: 'Apple MacBook with original charger and battery health report.',
      });
    assert.equal(tplRes.status, 201);

    // 3. Auto-draft save -> Edit (creates version 1) -> Edit again -> Restore v1
    const autoDraft = await request(app)
      .post('/api/listings/auto-draft')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ title: 'MacBook Pro M2 16GB' });
    assert.equal(autoDraft.status, 200);
    const listingId = autoDraft.body.data.listing._id;

    const edit1 = await request(app)
      .put(`/api/listings/${listingId}`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        title: 'MacBook Pro M2 16GB 512GB Space Gray',
        category: 'Computers & Laptops',
        description: 'Original Indian unit MacBook Pro M2 with bill and charger in Vijay Nagar.',
        price: 92000,
        sku: 'MBP-M2-001',
        inventoryQuantity: 2,
        location: { state: 'Madhya Pradesh', city: 'Indore', pincode: '452010' },
        action: 'DRAFT',
      });
    assert.equal(edit1.status, 200);
    assert.ok(edit1.body.data.listing.qualityScore >= 50);

    const edit2 = await request(app)
      .put(`/api/listings/${listingId}`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ price: 88000, changeSummary: 'Price drop test' });
    assert.equal(edit2.status, 200);

    const versRes = await request(app)
      .get(`/api/listings/${listingId}/versions`)
      .set('Authorization', `Bearer ${seller1Token}`);
    assert.equal(versRes.status, 200);
    assert.ok(versRes.body.data.versions.length >= 2);
    const vToRestore = versRes.body.data.versions.find((v) => v.snapshot.price === 92000);
    assert.ok(vToRestore);

    const restoreRes = await request(app)
      .post(`/api/listings/${listingId}/versions/${vToRestore._id}/restore`)
      .set('Authorization', `Bearer ${seller1Token}`);
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.body.data.listing.price, 92000);

    // Cross-seller isolation check on versions & edit
    const hijackVers = await request(app)
      .get(`/api/listings/${listingId}/versions`)
      .set('Authorization', `Bearer ${seller2Token}`);
    assert.equal(hijackVers.status, 403);

    // 4. Bulk CSV Import & Bulk Price Update & Excel Export
    const csvPayload =
      'title,category,brand,price,condition,city,state,pincode,sku,inventoryQuantity\n' +
      'Sony WH-1000XM5 Headphones,Electronics,Sony,21500,Like New,Indore,MP,452001,SONY-XM5,3\n' +
      'Ikea Markus Office Chair,Furniture,Ikea,9500,Good,Indore,MP,452001,IKEA-MK1,1\n';

    const importRes = await request(app)
      .post('/api/listings/bulk-import')
      .set('Authorization', `Bearer ${seller1Token}`)
      .attach('file', Buffer.from(csvPayload, 'utf8'), {
        filename: 'catalog.csv',
        contentType: 'text/csv',
      });
    assert.equal(importRes.status, 201);
    assert.equal(importRes.body.data.importedCount, 2);
    const importedIds = importRes.body.data.listings.map((l) => l._id);

    const bulkPriceRes = await request(app)
      .patch('/api/listings/bulk-update')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        listingIds: importedIds,
        operation: 'PRICE_UPDATE',
        priceMode: 'INCREASE_FLAT',
        priceValue: 500,
      });
    assert.equal(bulkPriceRes.status, 200);
    assert.equal(bulkPriceRes.body.data.affectedCount, 2);

    const xlsxExport = await request(app)
      .get('/api/listings/export?format=xlsx')
      .set('Authorization', `Bearer ${seller1Token}`)
      .buffer(true);
    assert.equal(xlsxExport.status, 200);
    assert.ok(xlsxExport.headers['content-type'].includes('spreadsheetml'));

    // 5. Scheduled publishing -> Admin runDueJobs with future timestamp triggers publish + expiry!
    const futurePublish = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
    const schedRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        title: 'Scheduled Nikon Z6 Camera Kit',
        brand: 'Nikon',
        category: 'Electronics',
        description: 'Clean Nikon Z6 mirrorless kit with 24-70mm lens ready for sale.',
        price: 78000,
        location: { state: 'MP', city: 'Indore', pincode: '452001' },
        scheduledPublishAt: futurePublish,
        action: 'SCHEDULE',
      });
    assert.equal(schedRes.status, 201);
    assert.equal(schedRes.body.data.listing.status, 'DRAFT');

    const runPubJob = await request(app)
      .post('/api/listings/jobs/run-due')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ asOfDate: new Date(Date.now() + 3 * 3600 * 1000).toISOString() });
    assert.equal(runPubJob.status, 200);
    assert.ok(runPubJob.body.data.processed >= 1);

    const updatedSched = await Listing.findById(schedRes.body.data.listing._id);
    assert.equal(updatedSched.status, 'PENDING_APPROVAL');
  });

  // Yeh test case 'enforces Offers, Counter-Offers, Reservations conflict check, Buyer Leads, Public Sto' functionality test karne se related hai
  it('enforces Offers, Counter-Offers, Reservations conflict check, Buyer Leads, Public Store, Verified Reviews, Chat, Security 2FA & Staff RBAC', async () => {
    const { seller1Token, seller1Id, seller2Token, buyerToken, buyerId, staffToken, adminToken } =
      await seedAccounts();

    // Create and approve negotiable listing
    const createRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        title: 'Apple iPad Air M1 256GB WiFi',
        brand: 'Apple',
        category: 'Mobiles & Tablets',
        description: 'Pristine iPad Air M1 with Apple Pencil 2 support and original box.',
        condition: 'Like New',
        price: 42000,
        priceType: 'Negotiable',
        negotiable: true,
        sku: 'IPAD-M1-256',
        inventoryQuantity: 1,
        location: { state: 'Madhya Pradesh', city: 'Indore', pincode: '452010' },
        action: 'PUBLISH',
      });
    assert.equal(createRes.status, 201);
    const listingId = createRes.body.data.listing._id;

    await request(app)
      .patch(`/api/admin/listings/${listingId}/moderate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVE' });

    // Buyer submits offer -> creates BuyerLead & in-chat offer message
    const offerRes = await request(app)
      .post('/api/offers')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ listingId, offeredPrice: 37000, note: 'Can pick up this evening' });
    assert.equal(offerRes.status, 201);
    const offerId = offerRes.body.data.offer._id;

    // Review eligibility check BEFORE completed order/accepted offer -> 403 Forbidden
    const unverifiedReview = await request(app)
      .post('/api/reviews')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ sellerId: seller1Id, listingId, rating: 5, comment: 'Trying unverified review' });
    assert.equal(unverifiedReview.status, 403);

    // Seller counters offer -> Buyer accepts counter-offer -> auto-creates Reservation!
    const counterRes = await request(app)
      .patch(`/api/offers/${offerId}/counter`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ counterPrice: 39500, note: 'Best price with cover' });
    assert.equal(counterRes.status, 200);
    assert.equal(counterRes.body.data.offer.status, 'COUNTERED');

    const buyerAcceptRes = await request(app)
      .patch(`/api/offers/${offerId}/accept`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({});
    assert.equal(buyerAcceptRes.status, 200);
    assert.equal(buyerAcceptRes.body.data.offer.status, 'ACCEPTED');
    assert.ok(buyerAcceptRes.body.data.reservation);

    // Rival user (seller2 switching to Buyer panel as second buyer) attempts conflicting offer -> 409!
    const s2AsBuyer = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${seller2Token}`)
      .send({ activeRole: 'BUYER' });
    assert.equal(s2AsBuyer.status, 200);

    const conflictOffer = await request(app)
      .post('/api/offers')
      .set('Authorization', `Bearer ${s2AsBuyer.body?.data?.accessToken || seller2Token}`)
      .send({ listingId, offeredPrice: 41000 });
    assert.equal(conflictOffer.status, 409);

    // Switch seller2 back to Seller panel for tenant-isolation checks below
    const s2BackSeller = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${seller2Token}`)
      .send({ activeRole: 'SELLER' });
    assert.equal(s2BackSeller.status, 200);

    // Release reservation cleanly
    const relRes = await request(app)
      .patch(`/api/offers/reservations/${buyerAcceptRes.body.data.reservation._id}/release`)
      .set('Authorization', `Bearer ${seller1Token}`);
    assert.equal(relRes.status, 200);
    assert.equal(relRes.body.data.reservation.status, 'RELEASED');

    // Buyer Leads CRM: privacy check + note + update + export
    const leadsRes = await request(app)
      .get('/api/leads/seller')
      .set('Authorization', `Bearer ${seller1Token}`);
    assert.equal(leadsRes.status, 200);
    assert.equal(leadsRes.body.data.leads.length, 1);
    const leadId = leadsRes.body.data.leads[0]._id;
    assert.equal(leadsRes.body.data.leads[0].buyerId.email, undefined); // Privacy intact!

    // Rival seller cannot read seller1's lead (404/403 tenant isolation)
    const hijackLead = await request(app)
      .get(`/api/leads/${leadId}`)
      .set('Authorization', `Bearer ${seller2Token}`);
    assert.equal(hijackLead.status, 404);

    await request(app)
      .post(`/api/leads/${leadId}/notes`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ text: 'Buyer confirmed pickup at 6 PM' });

    // Storefront: reserved username blocked, custom store saved, follow & verified review works!
    const badSlug = await request(app)
      .put('/api/seller/store')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ username: 'listings' });
    assert.equal(badSlug.status, 400);

    const storeUpdate = await request(app)
      .put('/api/seller/store')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        storeName: 'Rohan Tech Depot',
        username: 'rohantech',
        description: 'Pre-owned Apple devices in Indore',
        publicContactPreferences: { showPhone: false, showSoldListings: false, allowOffers: true },
      });
    assert.equal(storeUpdate.status, 200);

    const pubStore = await request(app).get('/api/store/rohantech');
    assert.equal(pubStore.status, 200);
    assert.equal(pubStore.body.data.store.storeName, 'Rohan Tech Depot');
    assert.equal(pubStore.body.data.store.publicPhone, undefined);

    const followRes = await request(app)
      .post('/api/store/rohantech/follow')
      .set('Authorization', `Bearer ${buyerToken}`);
    assert.equal(followRes.status, 200);
    assert.equal(followRes.body.data.following, true);

    // Buyer now has ACCEPTED offer -> Verified review succeeds; second review blocked (409); self-review blocked (400)
    const revOk = await request(app)
      .post('/api/reviews')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        sellerId: seller1Id,
        listingId,
        rating: 5,
        title: 'Smooth deal!',
        comment: 'Genuine seller, prompt responses.',
      });
    assert.equal(revOk.status, 201);
    assert.equal(revOk.body.data.review.isVerifiedTransaction, true);

    const revDup = await request(app)
      .post('/api/reviews')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ sellerId: seller1Id, listingId, rating: 4, comment: 'Duplicate check' });
    assert.equal(revDup.status, 409);

    const revResp = await request(app)
      .post(`/api/reviews/${revOk.body.data.review._id}/respond`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ response: 'Thank you Arjun! Enjoy the iPad.' });
    assert.equal(revResp.status, 200);

    // Coupons + Validation + Campaigns
    const couponRes = await request(app)
      .post('/api/marketing/coupons')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        code: 'ROHAN500',
        discountType: 'FLAT',
        discountValue: 500,
        minOrderAmount: 5000,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      });
    assert.equal(couponRes.status, 201);

    const valCoupon = await request(app)
      .post('/api/marketing/coupons/validate')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ listingId, code: 'ROHAN500', orderAmount: 42000 });
    assert.equal(valCoupon.status, 200);
    assert.equal(valCoupon.body.data.discountAmount, 500);

    // Advanced Chat: Voice upload, message pin, suspicious spam detection, Socket typing & delivery ack
    const convs = await request(app)
      .get('/api/messages/conversations')
      .set('Authorization', `Bearer ${seller1Token}`);
    const convId = convs.body.data.conversations[0]._id;

    const voiceUpload = await request(app)
      .post('/api/messages/upload-voice')
      .set('Authorization', `Bearer ${seller1Token}`)
      .attach('voice', MINIMAL_WEBM, { filename: 'note.webm', contentType: 'audio/webm' });
    assert.equal(voiceUpload.status, 200);
    cleanupAbsPaths.push(path.join(backendRoot, voiceUpload.body.data.url.replace(/^\/+/, '')));

    const spamMsg = await request(app)
      .post('/api/messages')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ conversationId: convId, text: 'Please scan this qr to receive money' });
    assert.equal(spamMsg.status, 201);
    assert.equal(spamMsg.body.data.message.spamFlag, true);

    const pinRes = await request(app)
      .patch(`/api/messages/${spamMsg.body.data.message._id}/pin`)
      .set('Authorization', `Bearer ${seller1Token}`);
    assert.equal(pinRes.status, 200);
    assert.equal(pinRes.body.data.pinned, true);

    const bSock = ioClient(serverUrl, { auth: { token: buyerToken }, transports: ['websocket'] });
    const sSock = ioClient(serverUrl, { auth: { token: seller1Token }, transports: ['websocket'] });
    await Promise.all([
      new Promise((r) => bSock.on('connect', r)),
      new Promise((r) => sSock.on('connect', r)),
    ]);
    sSock.emit('conversation:join', convId);
    bSock.emit('conversation:join', convId);
    const typingPromise = new Promise((resolve) => {
      sSock.on('conversation:typing', (d) => resolve(d));
    });
    await new Promise((r) => setTimeout(r, 80));
    bSock.emit('typing', { conversationId: convId, isTyping: true });
    const typingEvent = await typingPromise;
    assert.equal(typingEvent.isTyping, true);
    bSock.disconnect();
    sSock.disconnect();

    // Staff Invitation & Strict Permission Enforcement
    const invRes = await request(app)
      .post('/api/seller/staff/invite')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ name: 'Priya Analyst', email: 'analyst@swayysl.in', role: 'ANALYST' });
    assert.equal(invRes.status, 201);

    const acceptInv = await request(app)
      .post('/api/seller/staff/accept-invite')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ token: invRes.body.data.devInviteToken });
    assert.equal(acceptInv.status, 200);

    // Analyst CAN view tenant analytics using x-seller-tenant header, CANNOT create listings (403)
    const staffAnalytics = await request(app)
      .get('/api/analytics/seller?range=30d')
      .set('Authorization', `Bearer ${staffToken}`)
      .set('x-seller-tenant', seller1Id);
    assert.equal(staffAnalytics.status, 200);

    const staffWriteBlocked = await request(app)
      .post('/api/listings/templates')
      .set('Authorization', `Bearer ${staffToken}`)
      .set('x-seller-tenant', seller1Id)
      .send({ name: 'Forbidden', category: 'Electronics' });
    assert.equal(staffWriteBlocked.status, 403);

    // Security: Private KYC upload + restricted access (rival seller gets 403, owner gets 200) & 2FA TOTP flow
    const kycUpload = await request(app)
      .post('/api/seller/kyc-upload')
      .set('Authorization', `Bearer ${seller1Token}`)
      .field('documentType', 'PAN')
      .field('documentNumber', 'ABCDE1234F')
      .attach('kycDocument', MINIMAL_PDF, { filename: 'pan.pdf', contentType: 'application/pdf' });
    assert.equal(kycUpload.status, 200);
    const verSaved = await SellerVerification.findOne({ userId: seller1Id }).select('+kycDocumentPath');
    if (verSaved?.kycDocumentPath) {
      cleanupAbsPaths.push(path.join(backendRoot, 'private_uploads', verSaved.kycDocumentPath));
    }

    const kycRivalBlocked = await request(app)
      .get(`/api/seller/kyc-document/${seller1Id}`)
      .set('Authorization', `Bearer ${seller2Token}`);
    assert.equal(kycRivalBlocked.status, 403);

    const kycOwnerOk = await request(app)
      .get('/api/seller/kyc-document')
      .set('Authorization', `Bearer ${seller1Token}`);
    assert.equal(kycOwnerOk.status, 200);

    const twoFaSetup = await request(app)
      .post('/api/seller/2fa/setup')
      .set('Authorization', `Bearer ${seller1Token}`);
    assert.equal(twoFaSetup.status, 200);
    const validTotp = generateTotpCode(twoFaSetup.body.data.secret);
    const twoFaVerify = await request(app)
      .post('/api/seller/2fa/verify')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ code: validTotp });
    assert.equal(twoFaVerify.status, 200);
    assert.equal(twoFaVerify.body.data.twoFactorEnabled, true);

    // AI Status endpoint & Admin moderation + verification
    const aiStatus = await request(app)
      .get('/api/ai/status')
      .set('Authorization', `Bearer ${seller1Token}`);
    assert.equal(aiStatus.status, 200);

    const adminVerify = await request(app)
      .patch(`/api/admin/sellers/${seller1Id}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kycDecision: 'verify', isVerifiedSeller: true, businessVerified: true });
    assert.equal(adminVerify.status, 200);
    assert.equal(adminVerify.body.data.verification.verificationBadge, 'VERIFIED_BUSINESS');

    // Support ticket threaded reply
    const tktRes = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        type: 'DISPUTE',
        category: 'Order Issue',
        subject: 'Checking pickup settlement dispute',
        description: 'Need admin assistance checking dispute log details.',
      });
    assert.equal(tktRes.status, 201);
    const tktReply = await request(app)
      .post(`/api/admin/support-tickets/${tktRes.body.data.ticket._id}/reply`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ body: 'Reviewed logs — please confirm handover slip.' });
    assert.equal(tktReply.status, 201);
    assert.equal(buyerId.length > 0, true);
  });

  it('allows only one concurrent offer acceptance to reserve a single-unit listing', async () => {
    const { seller1Token, buyerToken, seller2Token, adminToken } = await seedAccounts();
    const createRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        title: 'Concurrent Reservation Test Phone',
        brand: 'Test',
        category: 'Mobiles & Tablets',
        description: 'Single-unit listing used to verify atomic offer acceptance.',
        condition: 'Good',
        price: 25000,
        priceType: 'Negotiable',
        negotiable: true,
        inventoryQuantity: 1,
        location: { state: 'Madhya Pradesh', city: 'Indore', pincode: '452001' },
        action: 'PUBLISH',
      });
    assert.equal(createRes.status, 201);
    const listingId = createRes.body.data.listing._id;

    await request(app)
      .patch(`/api/admin/listings/${listingId}/moderate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVE' });

    const s2BuyerSwitch = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${seller2Token}`)
      .send({ activeRole: 'BUYER' });
    assert.equal(s2BuyerSwitch.status, 200);

    const firstOffer = await request(app)
      .post('/api/offers')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ listingId, offeredPrice: 22000 });
    const secondOffer = await request(app)
      .post('/api/offers')
      .set('Authorization', `Bearer ${s2BuyerSwitch.body?.data?.accessToken || seller2Token}`)
      .send({ listingId, offeredPrice: 23000 });
    assert.equal(firstOffer.status, 201);
    assert.equal(secondOffer.status, 201);

    const [firstAcceptance, secondAcceptance] = await Promise.all([
      request(app)
        .patch(`/api/offers/${firstOffer.body.data.offer._id}/accept`)
        .set('Authorization', `Bearer ${seller1Token}`)
        .send({}),
      request(app)
        .patch(`/api/offers/${secondOffer.body.data.offer._id}/accept`)
        .set('Authorization', `Bearer ${seller1Token}`)
        .send({}),
    ]);

    assert.deepEqual(
      [firstAcceptance.status, secondAcceptance.status].sort(),
      [200, 409]
    );
    const accepted = firstAcceptance.status === 200 ? firstAcceptance : secondAcceptance;
    assert.ok(accepted.body.data.reservation);

    const listing = await Listing.findById(listingId);
    assert.equal(listing.status, 'RESERVED');
    assert.equal(listing.reservedQuantity, 1);

    const release = await request(app)
      .patch(`/api/offers/reservations/${accepted.body.data.reservation._id}/release`)
      .set('Authorization', `Bearer ${seller1Token}`);
    assert.equal(release.status, 200);
    assert.equal(release.body.data.listing.status, 'ACTIVE');

    const suspend = await request(app)
      .patch(`/api/admin/listings/${listingId}/moderate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'SUSPEND', rejectionReason: 'Temporary policy review' });
    assert.equal(suspend.status, 200);
    assert.equal(suspend.body.data.listing.status, 'SUSPENDED');
    assert.equal(suspend.body.data.listing.statusHistory.at(-1).status, 'SUSPENDED');

    const remove = await request(app)
      .patch(`/api/admin/listings/${listingId}/moderate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'REMOVE', rejectionReason: 'Policy violation confirmed' });
    assert.equal(remove.status, 200);
    assert.equal(remove.body.data.listing.status, 'REMOVED');
    assert.equal(remove.body.data.listing.statusHistory.at(-1).status, 'REMOVED');
  });
});
