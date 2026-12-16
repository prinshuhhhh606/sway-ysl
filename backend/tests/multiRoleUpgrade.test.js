import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import request from 'supertest';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_multirole_upgrade_suite';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_for_multirole_upgrade_suite';

const { default: app } = await import('../src/app.js');
const { User, USER_ROLES } = await import('../src/models/User.js');
const { Seller, SELLER_APPROVAL_STATUSES } = await import('../src/models/Seller.js');
const { SellerVerification } = await import('../src/models/SellerVerification.js');
const { Listing } = await import('../src/models/Listing.js');
const { AdminRole } = await import('../src/models/AdminRole.js');
const { AuditLog } = await import('../src/models/AuditLog.js');
const { resetSeedCache } = await import('../src/config/seedDefaults.js');
const { runMultiRoleMigration } = await import('../src/scripts/migrateMultiRole.js');

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27105;
let mongodProcess = null;
let tempDbPath = null;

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

// Yeh test lifecycle hook (before) database aur server test setup/cleanup se related hai
before(async () => {
  let uri = process.env.TEST_MONGO_URI;
  if (!uri && fs.existsSync(SYSTEM_MONGOD)) {
    tempDbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'voicemarket-multirole-'));
    mongodProcess = await startLocalMongod(tempDbPath, TEST_PORT);
    uri = `mongodb://127.0.0.1:${TEST_PORT}/swayysl_multirole_test`;
  } else if (!uri) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    const mem = await MongoMemoryServer.create();
    mongodProcess = { kill: () => mem.stop() };
    uri = mem.getUri();
  }
  await mongoose.connect(uri);
});

// Yeh test lifecycle hook (after) database aur server test setup/cleanup se related hai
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

// Yeh test lifecycle hook (beforeEach) database aur server test setup/cleanup se related hai
beforeEach(async () => {
  resetSeedCache();
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
});

const SAMPLE_LISTING_PAYLOAD = {
  title: 'Sony WH-1000XM5 Headphones Mint Box',
  brand: 'Sony',
  model: 'WH-1000XM5',
  category: 'Electronics',
  description: 'Purchased 3 months ago with original bill and carry case in Indore.',
  condition: 'Like New',
  price: 21500,
  location: { state: 'Madhya Pradesh', city: 'Indore', pincode: '452001' },
  action: 'PUBLISH',
};

// Yeh test suite 'SWAYYSL Multi-Role RBAC, Seller Approval Lifecycle & Migration Suite' module behaviors verify karne se related hai
describe('SWAYYSL Multi-Role RBAC, Seller Approval Lifecycle & Migration Suite', () => {
  // Yeh test case 'covers scenarios 1-4: BUYER registration, login, existing BUYER upgrading to SELLER o' functionality test karne se related hai
  it('covers scenarios 1-4: BUYER registration, login, existing BUYER upgrading to SELLER on same account, and duplicate prevention (#14)', async () => {
    // 1. New buyer registration + rejects privileged self-registration
    const badRoleReg = await request(app).post('/api/auth/register').send({
      name: 'Hacker',
      email: 'hack@test.in',
      password: 'Password123',
      role: 'SELLER',
    });
    assert.equal(badRoleReg.status, 400);

    const buyerReg = await request(app).post('/api/auth/register').send({
      name: 'Riya Buyer',
      email: 'riya@test.in',
      phone: '9826090001',
      password: 'Password123',
    });
    assert.equal(buyerReg.status, 201);
    assert.deepEqual(buyerReg.body.data.user.roles, ['BUYER']);
    assert.equal(buyerReg.body.data.user.password, undefined);
    const buyerToken = buyerReg.body.data.accessToken;

    // 2. Buyer login + pure BUYER rejected on /api/seller/login
    const buyerLogin = await request(app).post('/api/auth/login').send({
      email: 'riya@test.in',
      password: 'Password123',
    });
    assert.equal(buyerLogin.status, 200);
    assert.deepEqual(buyerLogin.body.data.user.roles, ['BUYER']);

    const pureBuyerSellerLogin = await request(app).post('/api/seller/login').send({
      identifier: 'riya@test.in',
      password: 'Password123',
    });
    assert.equal(pureBuyerSellerLogin.status, 403);

    // 3. Existing BUYER upgrades via POST /api/seller/register (authenticated) WITHOUT duplicate User
    const upgradeRes = await request(app)
      .post('/api/seller/register')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        phone: '9826090001',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pincode: '452001',
        storeName: 'Riya Tech Finds',
        businessType: 'INDIVIDUAL',
        acceptTerms: true,
      });
    assert.equal(upgradeRes.status, 201);
    assert.equal(await User.countDocuments({ email: 'riya@test.in' }), 1);
    assert.deepEqual(upgradeRes.body.data.user.roles, ['BUYER', 'SELLER']);
    assert.equal(upgradeRes.body.data.seller.approvalStatus, SELLER_APPROVAL_STATUSES.PENDING);
    assert.equal(upgradeRes.body.data.seller.isActive, false);
    assert.ok(upgradeRes.body.data.seller.submittedAt);
    assert.equal(upgradeRes.body.data.seller.storeName, 'Riya Tech Finds');

    // 14. Duplicate seller profile creation prevented on both /seller/register and /seller/onboard
    const dupSellerReg = await request(app)
      .post('/api/seller/register')
      .set('Authorization', `Bearer ${upgradeRes.body.data.accessToken}`)
      .send({
        phone: '9826090001',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pincode: '452001',
        acceptTerms: true,
      });
    assert.equal(dupSellerReg.status, 409);

    const dupOnboard = await request(app)
      .post('/api/seller/onboard')
      .set('Authorization', `Bearer ${upgradeRes.body.data.accessToken}`)
      .send({
        phone: '9826090001',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pincode: '452001',
        acceptTerms: true,
      });
    assert.equal(dupOnboard.status, 409);
    assert.equal(await Seller.countDocuments({ userId: upgradeRes.body.data.user.id }), 1);

    // 4. Dual-role buyer & seller login returns roles + sellerApproval and accesses buyer dashboard
    const dualSellerLogin = await request(app).post('/api/seller/login').send({
      identifier: 'riya@test.in',
      password: 'Password123',
    });
    assert.equal(dualSellerLogin.status, 200);
    assert.deepEqual(dualSellerLogin.body.data.user.roles, ['BUYER', 'SELLER']);
    assert.equal(dualSellerLogin.body.data.sellerApproval.approvalStatus, 'PENDING');
    assert.equal(dualSellerLogin.body.data.sellerApproval.isApproved, false);

    const buyerDash = await request(app)
      .get('/api/users/buyer-dashboard')
      .set('Authorization', `Bearer ${dualSellerLogin.body.data.accessToken}`);
    assert.equal(buyerDash.status, 200);
  });

  // Yeh test case 'covers scenarios 5-8: PENDING, APPROVED, REJECTED, SUSPENDED seller enforcement' functionality test karne se related hai
  it('covers scenarios 5-8: PENDING, APPROVED, REJECTED, SUSPENDED seller enforcement', async () => {
    await User.create({
      name: 'Admin Reviewer',
      email: 'adminrev@test.in',
      password: 'Password123',
      roles: [USER_ROLES.ADMIN],
      isVerified: true,
    });
    const adminToken = (
      await request(app).post('/api/auth/login').send({
        email: 'adminrev@test.in',
        password: 'Password123',
      })
    ).body.data.accessToken;

    const sellerReg = await request(app).post('/api/seller/register').send({
      name: 'Karan Seller',
      email: 'karan@test.in',
      phone: '9826090002',
      password: 'Password123',
      confirmPassword: 'Password123',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      storeName: 'Karan Audio Hub',
      acceptTerms: true,
    });
    assert.equal(sellerReg.status, 201);
    const sellerToken = sellerReg.body.data.accessToken;
    const sellerUserId = sellerReg.body.data.user.id;
    const sellerProfileId = sellerReg.body.data.seller.id;
    assert.equal(sellerReg.body.data.seller.approvalStatus, 'PENDING');
    assert.equal(sellerReg.body.data.seller.isActive, false);

    // 5. Pending seller CANNOT publish products, manage listings, view seller orders, or request payouts
    assert.equal(
      (
        await request(app)
          .post('/api/listings')
          .set('Authorization', `Bearer ${sellerToken}`)
          .send(SAMPLE_LISTING_PAYLOAD)
      ).status,
      403
    );
    assert.equal(
      (
        await request(app)
          .get('/api/orders/seller')
          .set('Authorization', `Bearer ${sellerToken}`)
      ).status,
      403
    );
    assert.equal(
      (
        await request(app)
          .post('/api/payments/payout-request')
          .set('Authorization', `Bearer ${sellerToken}`)
          .send({ amount: 500, method: 'UPI' })
      ).status,
      403
    );

    // Pending seller MUST NOT open Seller Dashboard or edit seller profile until approved & switched to Seller Panel
    const pendingDash = await request(app)
      .get('/api/seller/dashboard')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(pendingDash.status, 403);

    const pendingAppStatus = await request(app)
      .get('/api/seller/applications/me')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(pendingAppStatus.status, 200);
    assert.equal(pendingAppStatus.body.data.seller.approvalStatus, 'PENDING');
    assert.equal(pendingAppStatus.body.data.seller.isActive, false);

    const blockedPendingEdit = await request(app)
      .put('/api/seller/profile')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ storeName: 'Karan Pro Audio Store' });
    assert.equal(blockedPendingEdit.status, 403);

    const buyerDashWhilePending = await request(app)
      .get('/api/users/buyer-dashboard')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(buyerDashWhilePending.status, 200);

    // 16. Seller CANNOT approve themselves through Postman
    const selfApproveProfile = await request(app)
      .put('/api/seller/profile')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ approvalStatus: 'APPROVED', isActive: true });
    assert.equal(selfApproveProfile.status, 403);

    const selfApproveAdmin = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/approve`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({});
    assert.equal(selfApproveAdmin.status, 403);

    // Admin fetches seller details by Seller._id
    const detailRes = await request(app)
      .get(`/api/admin/sellers/${sellerProfileId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.data.seller.storeName, 'Karan Audio Hub');

    // 6 & 9-10. Admin approves seller via PATCH /api/admin/sellers/:id/approve -> Seller switches to Seller Panel & publishes products
    const approveRes = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isVerifiedSeller: true });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.seller.approvalStatus, 'APPROVED');
    assert.equal(approveRes.body.data.seller.isActive, true);
    assert.ok(approveRes.body.data.seller.approvedAt);
    assert.ok(approveRes.body.data.seller.approvedBy);

    const switchToSellerPanel = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ activeRole: 'SELLER' });
    assert.equal(switchToSellerPanel.status, 200);
    const activeSellerToken = switchToSellerPanel.body?.data?.accessToken || sellerToken;

    const permittedEdit = await request(app)
      .put('/api/seller/profile')
      .set('Authorization', `Bearer ${activeSellerToken}`)
      .send({ storeName: 'Karan Pro Audio Store' });
    assert.equal(permittedEdit.status, 200);
    assert.equal(permittedEdit.body.data.seller.storeName, 'Karan Pro Audio Store');

    const publishRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${activeSellerToken}`)
      .send(SAMPLE_LISTING_PAYLOAD);
    assert.equal(publishRes.status, 201);
    const listingId = publishRes.body.data.listing._id;

    await Listing.updateOne({ _id: listingId }, { $set: { status: 'ACTIVE' } });

    // 11-12. Admin rejects seller via PATCH /api/admin/sellers/:id/reject -> rejected seller CANNOT sell, CAN resubmit if allowed
    const rejectRes = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Invalid GST/PAN mismatch', resubmissionAllowed: true });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.body.data.seller.approvalStatus, 'REJECTED');
    assert.equal(rejectRes.body.data.seller.isActive, false);
    assert.ok(rejectRes.body.data.seller.rejectedAt);
    assert.ok(rejectRes.body.data.seller.rejectedBy);

    const rejectedPublish = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send(SAMPLE_LISTING_PAYLOAD);
    assert.equal(rejectedPublish.status, 403);

    const rejectedSwitch = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ activeRole: 'SELLER' });
    assert.equal(rejectedSwitch.status, 403);
    assert.match(rejectedSwitch.body.message, /rejected/i);

    const rejectedOrders = await request(app)
      .get('/api/orders/seller')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(rejectedOrders.status, 403);

    // Resubmission resets to PENDING (isActive: false), then Admin approves again
    const resubmitRes = await request(app)
      .post('/api/seller/resubmit')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ storeName: 'Karan Resubmitted Store' });
    assert.equal(resubmitRes.status, 200);
    assert.equal(resubmitRes.body.data.seller.approvalStatus, 'PENDING');
    assert.equal(resubmitRes.body.data.seller.isActive, false);

    await request(app)
      .patch(`/api/admin/sellers/${sellerUserId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

    // 13-15. Admin suspends approved seller -> immediately loses selling permissions; login shows suspended state on limited dashboard, reactivate restores
    const suspendRes = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/suspend`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ suspended: true, reason: 'Counterfeit complaint' });
    assert.equal(suspendRes.status, 200);
    assert.equal(suspendRes.body.data.seller.approvalStatus, 'SUSPENDED');
    assert.equal(suspendRes.body.data.seller.isActive, false);
    assert.ok(suspendRes.body.data.seller.suspendedAt);
    assert.ok(suspendRes.body.data.seller.suspendedBy);

    const suspendedSellerLogin = await request(app).post('/api/seller/login').send({
      identifier: 'karan@test.in',
      password: 'Password123',
    });
    assert.equal(suspendedSellerLogin.status, 200);
    assert.equal(suspendedSellerLogin.body.data.sellerApproval.approvalStatus, 'SUSPENDED');

    const suspendedListing = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send(SAMPLE_LISTING_PAYLOAD);
    assert.equal(suspendedListing.status, 403);

    const buyerStillWorks = await request(app)
      .get('/api/users/buyer-dashboard')
      .set('Authorization', `Bearer ${sellerToken}`);
    assert.equal(buyerStillWorks.status, 200);

    // Admin reactivates seller cleanly via PATCH /api/admin/sellers/:id/reactivate
    const reactivateRes = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/reactivate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Compliance check cleared' });
    assert.equal(reactivateRes.status, 200);
    assert.equal(reactivateRes.body.data.seller.approvalStatus, 'APPROVED');
    assert.equal(reactivateRes.body.data.seller.isActive, true);

    const switchAfterReactivate = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ activeRole: 'SELLER' });
    assert.equal(switchAfterReactivate.status, 200);

    const publishAfterReactivate = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${switchAfterReactivate.body?.data?.accessToken || sellerToken}`)
      .send(SAMPLE_LISTING_PAYLOAD);
    assert.equal(publishAfterReactivate.status, 201);
  });

  // Yeh test case 'covers scenarios 9-13 & 15: strict RBAC boundaries, anti-escalation, refresh rotation' functionality test karne se related hai
  it('covers scenarios 9-13 & 15: strict RBAC boundaries, anti-escalation, refresh rotation, logout & no secret leakage', async () => {
    const buyerReg = await request(app).post('/api/auth/register').send({
      name: 'Nitin Buyer',
      email: 'nitin@test.in',
      password: 'Password123',
    });
    const buyerToken = buyerReg.body.data.accessToken;

    const sellerReg = await request(app).post('/api/seller/register').send({
      name: 'Sonia Seller',
      email: 'sonia@test.in',
      phone: '9826090003',
      password: 'Password123',
      confirmPassword: 'Password123',
      city: 'Bhopal',
      state: 'Madhya Pradesh',
      pincode: '462001',
      acceptTerms: true,
    });
    const sellerToken = sellerReg.body.data.accessToken;

    await User.create({
      name: 'Root Super',
      email: 'root@test.in',
      password: 'Password123',
      roles: [USER_ROLES.SUPER_ADMIN],
      isVerified: true,
    });
    const superToken = (
      await request(app).post('/api/auth/login').send({
        email: 'root@test.in',
        password: 'Password123',
      })
    ).body.data.accessToken;

    // 12. Super Admin creates & suspends Admin account
    const createAdminRes = await request(app)
      .post('/api/super-admin/admins')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: 'Platform Admin',
        email: 'admin@test.in',
        password: 'Password123',
        permissions: ['MANAGE_USERS', 'VERIFY_SELLERS'],
      });
    assert.equal(createAdminRes.status, 201);
    const adminId = createAdminRes.body.data.admin.id;
    assert.deepEqual(createAdminRes.body.data.admin.roles, ['ADMIN']);

    const adminToken = (
      await request(app).post('/api/auth/login').send({
        email: 'admin@test.in',
        password: 'Password123',
      })
    ).body.data.accessToken;

    // 9 & 10. Buyer & Seller CANNOT access Admin or Super Admin APIs
    assert.equal(
      (await request(app).get('/api/admin/sellers').set('Authorization', `Bearer ${buyerToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).get('/api/admin/sellers').set('Authorization', `Bearer ${sellerToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).get('/api/super-admin/admins').set('Authorization', `Bearer ${buyerToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).get('/api/super-admin/admins').set('Authorization', `Bearer ${sellerToken}`)).status,
      403
    );

    // 11. Admin CANNOT access Super Admin APIs
    assert.equal(
      (await request(app).get('/api/super-admin/overview').set('Authorization', `Bearer ${adminToken}`)).status,
      403
    );
    assert.equal(
      (
        await request(app)
          .post('/api/super-admin/admins')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ name: 'Escalated', email: 'esc@test.in', password: 'Password123' })
      ).status,
      403
    );

    // 13. User CANNOT modify their own role or seller approval status via profile update APIs
    const roleTamperUser = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ name: 'Hacked', roles: ['BUYER', 'ADMIN', 'SUPER_ADMIN'] });
    assert.equal(roleTamperUser.status, 403);
    const dbBuyer = await User.findById(buyerReg.body.data.user.id);
    assert.deepEqual(dbBuyer.getEffectiveRoles(), ['BUYER']);

    const approvalTamperSeller = await request(app)
      .put('/api/seller/profile')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ storeName: 'My Store', approvalStatus: 'APPROVED' });
    assert.equal(approvalTamperSeller.status, 403);
    const dbSeller = await Seller.findOne({ userId: sellerReg.body.data.user.id });
    assert.equal(dbSeller.approvalStatus, 'PENDING');

    // Super Admin can deactivate Admin -> Admin blocked
    await request(app)
      .patch(`/api/super-admin/admins/${adminId}/access`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ isActive: false });
    assert.equal(
      (await request(app).get('/api/admin/sellers').set('Authorization', `Bearer ${adminToken}`)).status,
      403
    );

    // 15. Refresh token rotation & logout invalidation & no secret leakage
    const freshLogin = await request(app).post('/api/auth/login').send({
      email: 'nitin@test.in',
      password: 'Password123',
    });
    const loginCookies = freshLogin.headers['set-cookie'];
    assert.equal(freshLogin.body.data.user.password, undefined);
    assert.equal(freshLogin.body.data.user.refreshTokenHash, undefined);

    const rotated = await request(app).post('/api/auth/refresh').set('Cookie', loginCookies);
    assert.equal(rotated.status, 200);
    const rotatedCookies = rotated.headers['set-cookie'];

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${rotated.body.data.accessToken}`);
    assert.equal(logoutRes.status, 200);

    const afterLogoutRefresh = await request(app).post('/api/auth/refresh').set('Cookie', rotatedCookies);
    assert.equal(afterLogoutRefresh.status, 401);
  });

  // Yeh test case 'runs idempotent backward-compatible migration on legacy USER/ADMIN/SUPER_ADMIN + Sell' functionality test karne se related hai
  it('runs idempotent backward-compatible migration on legacy USER/ADMIN/SUPER_ADMIN + Seller records cleanly', async () => {
    const legacyBuyerId = new mongoose.Types.ObjectId();
    const legacySellerUserId = new mongoose.Types.ObjectId();
    const legacyAdminId = new mongoose.Types.ObjectId();
    const legacySuperId = new mongoose.Types.ObjectId();

    await User.collection.insertMany([
      { _id: legacyBuyerId, name: 'Legacy Buyer', email: 'lb@test.in', password: 'x', role: 'USER', isActive: true },
      { _id: legacySellerUserId, name: 'Legacy Seller', email: 'ls@test.in', password: 'x', role: 'USER', isActive: true },
      { _id: legacyAdminId, name: 'Legacy Admin', email: 'la@test.in', password: 'x', role: 'ADMIN', isActive: true },
      { _id: legacySuperId, name: 'Legacy Super', email: 'lsa@test.in', password: 'x', role: 'SUPER_ADMIN', isActive: true },
    ]);

    await Seller.collection.insertOne({
      userId: legacySellerUserId,
      displayName: 'Legacy Shop',
      businessName: 'Legacy Verified Shop',
      phone: '9826011199',
      city: 'Indore',
      state: 'MP',
      pincode: '452001',
      kycStatus: 'verified',
      isVerifiedSeller: true,
      suspensionStatus: 'ACTIVE',
    });

    // Dry run must make zero DB mutations
    const drySummary = await runMultiRoleMigration({ dryRun: true });
    assert.equal(drySummary.dryRun, true);
    assert.equal(drySummary.usersUpdated, 4);
    assert.equal(drySummary.sellersUpdated, 1);
    const beforeDoc = await User.collection.findOne({ _id: legacyBuyerId });
    assert.equal(beforeDoc.roles, undefined);

    // Apply migration
    const run1 = await runMultiRoleMigration({ dryRun: false });
    assert.equal(run1.usersUpdated, 4);
    assert.equal(run1.sellerRolesLinked, 1);
    assert.equal(run1.sellersUpdated, 1);

    const [mBuyer, mSellerUser, mAdmin, mSuper, mSellerDoc] = await Promise.all([
      User.collection.findOne({ _id: legacyBuyerId }),
      User.collection.findOne({ _id: legacySellerUserId }),
      User.collection.findOne({ _id: legacyAdminId }),
      User.collection.findOne({ _id: legacySuperId }),
      Seller.collection.findOne({ userId: legacySellerUserId }),
    ]);

    assert.deepEqual(mBuyer.roles, ['BUYER']);
    assert.deepEqual(mSellerUser.roles, ['BUYER', 'SELLER']);
    assert.deepEqual(mAdmin.roles, ['ADMIN']);
    assert.deepEqual(mSuper.roles, ['SUPER_ADMIN']);
    assert.equal(mSellerDoc.approvalStatus, 'APPROVED');
    assert.equal(mSellerDoc.verificationStatus, 'VERIFIED');
    assert.equal(mSellerDoc.storeName, 'Legacy Verified Shop');
    assert.equal(await User.collection.countDocuments(), 4);

    // Re-running migration must be 100% idempotent
    const run2 = await runMultiRoleMigration({ dryRun: false });
    assert.equal(run2.usersUpdated, 0);
    assert.equal(run2.sellersUpdated, 0);
  });
});
