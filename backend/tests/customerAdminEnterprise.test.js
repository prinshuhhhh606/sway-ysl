import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import request from 'supertest';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_customer_admin_enterprise';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_for_customer_admin_enterprise';

const { default: app } = await import('../src/app.js');
const { initSocket } = await import('../src/socket/index.js');
const { resetSeedCache } = await import('../src/config/seedDefaults.js');
const { User, USER_ROLES } = await import('../src/models/User.js');
const { Seller } = await import('../src/models/Seller.js');
const { AdminRole } = await import('../src/models/AdminRole.js');
const { Listing } = await import('../src/models/Listing.js');
const { Category } = await import('../src/models/Category.js');
const { SavedSearch } = await import('../src/models/SavedSearch.js');
const { BrowsingHistory } = await import('../src/models/BrowsingHistory.js');
const { PlatformReport } = await import('../src/models/PlatformReport.js');
const { SupportTicket } = await import('../src/models/SupportTicket.js');
const { SupportMessage } = await import('../src/models/SupportMessage.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { CmsContent } = await import('../src/models/CmsContent.js');
const { PlatformConfig } = await import('../src/models/PlatformConfig.js');
const { Notification } = await import('../src/models/Notification.js');
const { AuditLog } = await import('../src/models/AuditLog.js');

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27102;
let mongodProcess = null;
let tempDbPath = null;
let httpServer = null;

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
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(proc);
      }
    }, 3500);

    // Yeh test helper 'on data' test environment setup aur execution se related hai
    const onData = (chunk) => {
      if (!settled && chunk.toString().includes('Waiting for connections')) {
        settled = true;
        clearTimeout(timer);
        resolve(proc);
      }
    };
    proc.stdout?.on('data', onData);
    proc.stderr?.on('data', onData);
    proc.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

// Yeh test suite 'SWAYYSL Customer Discovery & Enterprise Admin/Super Admin Workflows' module behaviors verify karne se related hai
describe('SWAYYSL Customer Discovery & Enterprise Admin/Super Admin Workflows', () => {
  // Yeh test lifecycle hook (before) database aur server test setup/cleanup se related hai
  before(async () => {
    let uri = process.env.TEST_MONGO_URI;
    if (!uri && fs.existsSync(SYSTEM_MONGOD)) {
      tempDbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'swayysl-ent-db-'));
      mongodProcess = await startLocalMongod(tempDbPath, TEST_PORT);
      uri = `mongodb://127.0.0.1:${TEST_PORT}/swayysl_ent_test`;
    } else if (!uri) {
      const { MongoMemoryServer } = await import('mongodb-memory-server');
      const mem = await MongoMemoryServer.create();
      mongodProcess = { kill: () => mem.stop() };
      uri = mem.getUri();
    }
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
    httpServer = http.createServer(app);
    initSocket(httpServer);
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  });

  // Yeh test lifecycle hook (after) database aur server test setup/cleanup se related hai
  after(async () => {
    if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
    await mongoose.disconnect();
    if (mongodProcess) {
      await new Promise((resolve) => {
        mongodProcess.once('exit', resolve);
        mongodProcess.kill('SIGTERM');
        setTimeout(resolve, 3000);
      });
    }
    if (tempDbPath && fs.existsSync(tempDbPath)) {
      try {
        fs.rmSync(tempDbPath, { recursive: true, force: true });
      } catch {
        // Ignore Windows lock cleanup
      }
    }
  });

  // Yeh test lifecycle hook (beforeEach) database aur server test setup/cleanup se related hai
  beforeEach(async () => {
    resetSeedCache();
    await Promise.all([
      User.deleteMany({}),
      Seller.deleteMany({}),
      AdminRole.deleteMany({}),
      Listing.deleteMany({}),
      Category.deleteMany({}),
      SavedSearch.deleteMany({}),
      BrowsingHistory.deleteMany({}),
      PlatformReport.deleteMany({}),
      SupportTicket.deleteMany({}),
      SupportMessage.deleteMany({}),
      Conversation.deleteMany({}),
      Message.deleteMany({}),
      CmsContent.deleteMany({}),
      PlatformConfig.deleteMany({}),
      Notification.deleteMany({}),
      AuditLog.deleteMany({}),
    ]);
  });

  // Yeh test helper 'register and login' test environment setup aur execution se related hai
  async function registerAndLogin(name, email, role = USER_ROLES.BUYER) {
    const reg = await request(app).post('/api/auth/register').send({
      name,
      email,
      password: 'Password123',
      location: { city: 'Indore', state: 'Madhya Pradesh', country: 'India' },
    });
    assert.equal(reg.status, 201);
    if (role === USER_ROLES.SELLER) {
      const onboard = await request(app)
        .post('/api/seller/onboard')
        .set('Authorization', `Bearer ${reg.body.data.accessToken}`)
        .send({
          phone: `98260${Math.floor(10000 + Math.random() * 89999)}`,
          city: 'Indore',
          state: 'Madhya Pradesh',
          pincode: '452001',
          businessName: `${name} Store`,
          acceptTerms: true,
        });
      assert.equal(onboard.status, 201);
      await mongoose.model('Seller').updateOne(
        { userId: reg.body.data.user.id },
        { $set: { approvalStatus: 'APPROVED', isActive: true, verificationStatus: 'VERIFIED', kycStatus: 'verified' } }
      );
      await mongoose.model('User').updateOne(
        { _id: reg.body.data.user.id },
        { $set: { sellerStatus: 'APPROVED' } }
      );
      const switchRes = await request(app)
        .patch('/api/auth/active-role')
        .set('Authorization', `Bearer ${onboard.body.data.accessToken}`)
        .send({ activeRole: 'SELLER' });
      assert.equal(switchRes.status, 200);
      return {
        user: switchRes.body?.data?.user || onboard.body.data.user,
        token: switchRes.body?.data?.accessToken || onboard.body.data.accessToken,
      };
    }
    if (role !== USER_ROLES.BUYER) {
      await User.updateOne(
        { _id: reg.body.data.user.id },
        { $set: { roles: [role], role } }
      );
      const login = await request(app).post('/api/auth/login').send({
        email,
        password: 'Password123',
      });
      return { user: login.body.data.user, token: login.body.data.accessToken };
    }
    return { user: reg.body.data.user, token: reg.body.data.accessToken };
  }

  // Yeh test case 'supports Saved Searches, Price Drop Alerts, Compare, Geo Discovery, Reports & Custome' functionality test karne se related hai
  it('supports Saved Searches, Price Drop Alerts, Compare, Geo Discovery, Reports & Customer Disputes', async () => {
    const admin = await registerAndLogin('Admin One', 'admin.ent@test.com', USER_ROLES.ADMIN);
    const seller = await registerAndLogin('Seller Ria', 'seller.ent@test.com', USER_ROLES.SELLER);
    const buyer = await registerAndLogin('Buyer Aman', 'buyer.ent@test.com');

    // Customer saves a search alert for Indore Mobiles under 25k
    const ssRes = await request(app)
      .post('/api/saved-searches')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        name: 'Indore iPhones',
        query: 'iPhone',
        category: 'Mobiles & Tablets',
        city: 'Indore',
        maxPrice: 25000,
      });
    assert.equal(ssRes.status, 201);

    // Seller creates two listings (with lat/lng triggering 2dsphere geo index cleanly)
    const create1 = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        title: 'iPhone 13 Mini 128GB Clean',
        brand: 'Apple',
        model: 'iPhone 13 Mini',
        category: 'Mobiles & Tablets',
        description: 'Battery health 88%, original box included, Indore pickup.',
        condition: 'Like New',
        price: 22000,
        location: { state: 'Madhya Pradesh', city: 'Indore', area: 'Vijay Nagar', pincode: '452010', lat: 22.7533, lng: 75.8937 },
        action: 'PUBLISH',
      });
    assert.equal(create1.status, 201);
    const listing1Id = create1.body.data.listing._id;

    const create2 = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        title: 'OnePlus 11R 256GB Box Packed',
        brand: 'OnePlus',
        model: '11R',
        category: 'Mobiles & Tablets',
        description: 'Fast charging, scratchless AMOLED screen in Indore.',
        condition: 'New',
        price: 28000,
        location: { state: 'Madhya Pradesh', city: 'Indore', area: 'Palasia', pincode: '452001', lat: 22.7244, lng: 75.8839 },
        action: 'PUBLISH',
      });
    assert.equal(create2.status, 201);
    const listing2Id = create2.body.data.listing._id;

    // Approve both via Admin
    const app1 = await request(app)
      .patch(`/api/admin/listings/${listing1Id}/moderate`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ decision: 'APPROVE' });
    assert.equal(app1.status, 200);
    await request(app)
      .patch(`/api/admin/listings/${listing2Id}/moderate`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ decision: 'APPROVE' });

    // Buyer should have received SAVED_SEARCH_MATCH notification without duplicates
    const notifRes = await request(app)
      .get('/api/notifications?type=SAVED_SEARCH_MATCH')
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(notifRes.status, 200);
    assert.equal(notifRes.body.data.items.length, 1);

    // Geo radius discovery near Vijay Nagar Indore
    const geoRes = await request(app).get('/api/listings/public?lat=22.7533&lng=75.8937&radiusKm=15');
    assert.equal(geoRes.status, 200);
    assert.equal(geoRes.body.data.items.length, 2);
    assert.equal(typeof geoRes.body.data.items[0].distanceKm, 'number');

    // Compare both listings side-by-side (highlights lowest price bestValueListingId)
    const cmpRes = await request(app).get(`/api/listings/compare?ids=${listing1Id},${listing2Id}`);
    assert.equal(cmpRes.status, 200);
    assert.equal(cmpRes.body.data.items.length, 2);
    assert.equal(cmpRes.body.data.bestValueListingId, listing1Id);

    // Wishlist + Price Drop triggers PRICE_DROP notification
    await request(app)
      .post(`/api/listings/${listing2Id}/favourite`)
      .set('Authorization', `Bearer ${buyer.token}`);
    await request(app)
      .put(`/api/listings/${listing2Id}`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ price: 24500 });

    const dropNotifs = await request(app)
      .get('/api/notifications?type=PRICE_DROP')
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(dropNotifs.status, 200);
    assert.equal(dropNotifs.body.data.items.length, 1);

    // Viewing listing records BrowsingHistory & drives rule-based discovery
    await request(app)
      .get(`/api/listings/${listing1Id}`)
      .set('Authorization', `Bearer ${buyer.token}`);
    const discRes = await request(app)
      .get('/api/listings/discover')
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(discRes.status, 200);
    assert.equal(discRes.body.data.engine, 'rule_based_personalized');
    assert.ok(discRes.body.data.recentlyViewed.length >= 1);

    // Trust & Safety: duplicate report prevented cleanly
    const rep1 = await request(app)
      .post(`/api/listings/${listing1Id}/report`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ reportType: 'FAKE_PRODUCT', description: 'Suspicious duplicate listing copy' });
    assert.equal(rep1.status, 201);
    const repDup = await request(app)
      .post(`/api/listings/${listing1Id}/report`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ reportType: 'FAKE_PRODUCT', description: 'Repeated spam report' });
    assert.equal(repDup.status, 409);

    // Safe customer data export never exposes password hash
    const expRes = await request(app)
      .get('/api/customer/data-export')
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(expRes.status, 200);
    assert.equal(expRes.body.data.profile.password, undefined);

    // Public sitemap XML includes approved listings
    const xmlRes = await request(app).get('/api/public/sitemap.xml');
    assert.equal(xmlRes.status, 200);
    assert.ok(xmlRes.text.includes(`/listings/${listing1Id}`));

    // Footer newsletter subscription validates email, persists & handles duplicates cleanly
    const badSub = await request(app).post('/api/public/subscribe').send({ email: 'not-an-email' });
    assert.equal(badSub.status, 400);

    const sub1 = await request(app).post('/api/public/subscribe').send({ email: 'Deals@Test.com' });
    assert.equal(sub1.status, 201);
    assert.equal(sub1.body.data.subscribed, true);
    assert.equal(sub1.body.data.alreadySubscribed, false);

    const sub2 = await request(app).post('/api/public/subscribe').send({ email: 'deals@test.com' });
    assert.equal(sub2.status, 200);
    assert.equal(sub2.body.data.alreadySubscribed, true);
  });

  // Yeh test case 'enforces Admin RBAC permissions, Audited Chat Inspection, Category Delete Safety, CMS' functionality test karne se related hai
  it('enforces Admin RBAC permissions, Audited Chat Inspection, Category Delete Safety, CMS Sanitization & Super Admin Security Center', async () => {
    const superAdmin = await registerAndLogin('Root', 'super.ent@test.com', USER_ROLES.SUPER_ADMIN);
    const seller = await registerAndLogin('Seller Kavya', 'seller.rbac@test.com');
    const buyer = await registerAndLogin('Buyer Kabir', 'buyer.rbac@test.com');

    // Create Read-Only Analyst via Super Admin
    const analystCreate = await request(app)
      .post('/api/super-admin/admins')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({
        name: 'Analyst Mira',
        email: 'analyst@test.com',
        password: 'Password123',
        roleTitle: 'Read-only Analyst',
        permissions: ['READ_ONLY', 'VIEW_ANALYTICS'],
      });
    assert.equal(analystCreate.status, 201);

    const analystLogin = await request(app).post('/api/auth/login').send({
      email: 'analyst@test.com',
      password: 'Password123',
    });
    const analystToken = analystLogin.body.data.accessToken;

    // Analyst CAN view analytics overview
    const ovRes = await request(app)
      .get('/api/admin/analytics/overview?range=30d')
      .set('Authorization', `Bearer ${analystToken}`);
    assert.equal(ovRes.status, 200);

    // Analyst CANNOT mutate categories or suspend users (403 Read-only enforcement)
    const blockMut = await request(app)
      .post('/api/admin/categories')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({ name: 'Restricted Category' });
    assert.equal(blockMut.status, 403);

    // Super Admin creates normal unflagged vs flagged conversation and verifies admin can ONLY inspect flagged chats
    const listing = await Listing.create({
      sellerId: seller.user.id,
      title: 'Sony Camera A7',
      category: 'Electronics',
      description: 'Original Sony Alpha mirrorless camera in great condition.',
      price: 65000,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: 'ACTIVE',
    });
    const listingTwo = await Listing.create({
      sellerId: seller.user.id,
      title: 'Fujifilm X-T5 Mirrorless',
      category: 'Electronics',
      description: 'Second verified camera body in Indore with warranty.',
      price: 85000,
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
      status: 'ACTIVE',
    });

    const cleanConv = await Conversation.create({
      listingId: listing._id,
      buyerId: buyer.user.id,
      sellerId: seller.user.id,
      lastMessageText: 'Hello is this available?',
      suspiciousFlagged: false,
    });
    const flaggedConv = await Conversation.create({
      listingId: listingTwo._id,
      buyerId: buyer.user.id,
      sellerId: seller.user.id,
      lastMessageText: 'Send OTP pin now',
      suspiciousFlagged: true,
    });

    const unflaggedAttempt = await request(app)
      .get(`/api/admin/conversations/${cleanConv._id}/messages`)
      .set('Authorization', `Bearer ${superAdmin.token}`);
    assert.equal(unflaggedAttempt.status, 403);

    const flaggedAttempt = await request(app)
      .get(`/api/admin/conversations/${flaggedConv._id}/messages`)
      .set('Authorization', `Bearer ${superAdmin.token}`);
    assert.equal(flaggedAttempt.status, 200);

    // CMS update strips inline scripts safely
    const cmsRes = await request(app)
      .put('/api/admin/cms/faq')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({
        title: 'Clean FAQ',
        summary: 'Safe FAQ',
        content: 'Valid question<script>alert(1)</script> answer',
        status: 'PUBLISHED',
      });
    assert.equal(cmsRes.status, 200);
    assert.ok(!cmsRes.body.data.page.content.includes('<script>'));

    // Category delete safety blocks removing category that has listings
    const catDoc = await Category.findOne({ name: 'Electronics' });
    if (catDoc) {
      const delBlock = await request(app)
        .delete(`/api/admin/categories/${catDoc._id}`)
        .set('Authorization', `Bearer ${superAdmin.token}`);
      assert.equal(delBlock.status, 409);
    }

    // Super Admin Security Center reflects audit logs including ADMIN_VIEW_CONVERSATION
    const secRes = await request(app)
      .get('/api/super-admin/security-center')
      .set('Authorization', `Bearer ${superAdmin.token}`);
    assert.equal(secRes.status, 200);
    assert.ok(secRes.body.data.securityLogs.some((l) => l.action === 'ADMIN_VIEW_CONVERSATION'));
  });
});
