import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import request from 'supertest';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_unified_buyer_seller_suite';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_for_unified_buyer_seller_suite';

const { default: app } = await import('../src/app.js');
const { User, USER_ROLES, SELLER_STATUSES } = await import('../src/models/User.js');
const { Seller } = await import('../src/models/Seller.js');
const { SellerApplication } = await import('../src/models/SellerApplication.js');
const { SellerVerification } = await import('../src/models/SellerVerification.js');
const { AdminRole } = await import('../src/models/AdminRole.js');
const { Notification } = await import('../src/models/Notification.js');
const { Listing } = await import('../src/models/Listing.js');
const { resetSeedCache } = await import('../src/config/seedDefaults.js');

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27107;
let mongodProcess = null;
let tempDbPath = null;

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8ffff3f0005fe02fea73581840000000049454e44ae426082',
  'hex'
);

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
    tempDbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'swayysl-unified-role-'));
    mongodProcess = await startLocalMongod(tempDbPath, TEST_PORT);
    uri = `mongodb://127.0.0.1:${TEST_PORT}/swayysl_unified_role_test`;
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
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((c) => c.deleteMany({})));
  resetSeedCache();
});

// Yeh test helper 'create admin user with permissions' test environment setup aur execution se related hai
async function createAdminUserWithPermissions(email, permissions, role = USER_ROLES.ADMIN) {
  const adminUser = await User.create({
    name: 'Reviewer Admin',
    email,
    password: 'Password123',
    roles: [role],
    activeRole: role,
    isVerified: true,
    isActive: true,
  });

  if (role === USER_ROLES.ADMIN) {
    await AdminRole.create({
      userId: adminUser._id,
      roleTitle: `Test Role ${email}`,
      permissions,
      assignedBy: adminUser._id,
      isActive: true,
    });
  }

  const loginRes = await request(app).post('/api/auth/login').send({
    email,
    password: 'Password123',
  });
  return loginRes.body.data;
}

// Yeh test suite 'Unified Buyer + Seller Account System' module behaviors verify karne se related hai
describe('Unified Buyer + Seller Account System', () => {
  // Yeh test case 'enforces single-account Buyer onboarding, Become a Seller review workflow, role switc' functionality test karne se related hai
  it('enforces single-account Buyer onboarding, Become a Seller review workflow, role switching, and suspension revocation', async () => {
    // 1. Register new customer -> BUYER only, activeRole BUYER, NOT_APPLIED
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Prince Verma',
      email: 'prince@example.com',
      phone: '9826011122',
      password: 'Password123',
      location: { city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
    });

    assert.equal(regRes.status, 201);
    const buyerId = regRes.body.data.user.id;
    let token = regRes.body.data.accessToken;
    assert.deepEqual(regRes.body.data.user.roles, [USER_ROLES.BUYER]);
    assert.equal(regRes.body.data.user.activeRole, USER_ROLES.BUYER);
    assert.equal(regRes.body.data.user.sellerStatus, SELLER_STATUSES.NOT_APPLIED);

    // Buyer dashboard succeeds; Seller dashboard is denied
    const buyerDash1 = await request(app)
      .get('/api/users/buyer-dashboard')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(buyerDash1.status, 200);

    const sellerDashDenied = await request(app)
      .get('/api/users/seller-dashboard')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(sellerDashDenied.status, 403);

    // 2. Prevent self-elevation through registration / profile update / switch-role
    const spoofReg = await request(app).post('/api/auth/register').send({
      name: 'Attacker',
      email: 'attacker@example.com',
      password: 'Password123',
      role: 'SELLER',
    });
    assert.equal(spoofReg.status, 400);

    const profileSpoof = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Prince Verma', roles: ['BUYER', 'SELLER', 'ADMIN'], activeRole: 'ADMIN' });
    assert.equal(profileSpoof.status, 403);

    const earlySwitch = await request(app)
      .post('/api/users/switch-role')
      .set('Authorization', `Bearer ${token}`)
      .send({ activeRole: USER_ROLES.SELLER });
    assert.equal(earlySwitch.status, 403);

    // 3. Submit Become a Seller application on SAME user account with KYC image
    const applyRes = await request(app)
      .post('/api/seller/apply')
      .set('Authorization', `Bearer ${token}`)
      .field('fullName', 'Prince Verma')
      .field('mobile', '9826011122')
      .field('email', 'prince@example.com')
      .field('businessName', 'Prince Digital Store')
      .field('sellerType', 'BUSINESS')
      .field('address', '42 MG Road, Sapphire Square')
      .field('city', 'Indore')
      .field('state', 'Madhya Pradesh')
      .field('pincode', '452001')
      .field('documentType', 'PAN')
      .field('documentNumber', 'ABCDE1234F')
      .field('acceptTerms', 'true')
      .attach('document', TINY_PNG, { filename: 'pan-card.png', contentType: 'image/png' });

    assert.equal(applyRes.status, 201);
    assert.equal(applyRes.body.data.user.id, buyerId);
    assert.deepEqual(applyRes.body.data.user.roles, [USER_ROLES.BUYER]);
    assert.equal(applyRes.body.data.user.activeRole, USER_ROLES.BUYER);
    assert.equal(applyRes.body.data.user.sellerStatus, SELLER_STATUSES.PENDING_VERIFICATION);
    assert.equal(applyRes.body.data.application.verificationStatus, SELLER_STATUSES.PENDING_VERIFICATION);
    assert.equal(applyRes.body.data.application.documents.length, 1);

    // 4. Duplicate application while PENDING_VERIFICATION returns 409
    const dupApplyRes = await request(app)
      .post('/api/seller/apply')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fullName: 'Prince Verma',
        mobile: '9826011122',
        email: 'prince@example.com',
        sellerType: 'INDIVIDUAL',
        address: '42 MG Road',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pincode: '452001',
        documentType: 'PAN',
        documentNumber: 'ABCDE1234F',
        acceptTerms: true,
      });
    assert.equal(dupApplyRes.status, 409);

    // 5. Pending seller cannot access Seller Dashboard, switch role, or create listing
    const pendingDash = await request(app)
      .get('/api/seller/dashboard')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(pendingDash.status, 403);

    const pendingSwitch = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${token}`)
      .send({ activeRole: USER_ROLES.SELLER });
    assert.equal(pendingSwitch.status, 403);

    const pendingCreateListing = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Blocked Pending Seller Laptop',
        category: 'Computers & Laptops',
        subcategory: 'Laptops',
        description: 'Attempting to create listing while pending verification.',
        condition: 'Like New',
        price: 45000,
        images: [{ url: '/uploads/placeholder.jpg', isCover: true, order: 0 }],
        location: { state: 'Madhya Pradesh', city: 'Indore', area: 'Vijay Nagar', pincode: '452010' },
        action: 'DRAFT',
      });
    assert.equal(pendingCreateListing.status, 403);

    // Buyer tools still work seamlessly
    const myAppRes = await request(app)
      .get('/api/seller/applications/me')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(myAppRes.status, 200);
    assert.equal(myAppRes.body.data.application.sellerType, 'BUSINESS');

    // 6. Admin permission & privilege guard checks
    const readOnlyAdmin = await createAdminUserWithPermissions('readonly@example.com', [
      'MODERATE_LISTINGS',
    ]);
    const superAdmin = await createAdminUserWithPermissions(
      'superadmin@example.com',
      ['MANAGE_ADMINS', 'VERIFY_SELLERS'],
      USER_ROLES.SUPER_ADMIN
    );
    const verifyAdmin = await createAdminUserWithPermissions('verifier@example.com', [
      'VERIFY_SELLERS',
      'MANAGE_USERS',
    ]);

    const deniedAppsList = await request(app)
      .get('/api/admin/seller-applications')
      .set('Authorization', `Bearer ${readOnlyAdmin.accessToken}`);
    assert.equal(deniedAppsList.status, 403);

    const deniedModifySuperAdmin = await request(app)
      .patch(`/api/admin/customers/${superAdmin.user.id}`)
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`)
      .send({ name: 'Hijacked' });
    assert.equal(deniedModifySuperAdmin.status, 403);

    // 7. Permitted Admin views pending applications & uploaded KYC doc, then approves seller
    const appsList = await request(app)
      .get('/api/admin/seller-applications?status=PENDING_VERIFICATION')
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`);
    assert.equal(appsList.status, 200);
    assert.equal(appsList.body.data.applications.length, 1);
    const sellerProfileId = appsList.body.data.applications[0]._id;

    const kycDocRes = await request(app)
      .get(`/api/admin/sellers/${buyerId}/kyc-document`)
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`);
    assert.equal(kycDocRes.status, 200);
    assert.ok(kycDocRes.headers['content-type'].includes('image/png'));

    const approveRes = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/approve`)
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`)
      .send({ isVerifiedSeller: true, reason: 'All KYC documents verified cleanly' });
    assert.equal(approveRes.status, 200);

    // Only ONE User account exists in MongoDB; roles = [BUYER, SELLER]; sellerStatus = APPROVED
    const userCount = await User.countDocuments({ email: 'prince@example.com' });
    assert.equal(userCount, 1);
    const dbUserAfterApprove = await User.findById(buyerId);
    assert.deepEqual(
      [...dbUserAfterApprove.roles].sort(),
      [USER_ROLES.BUYER, USER_ROLES.SELLER].sort()
    );
    assert.equal(dbUserAfterApprove.sellerStatus, SELLER_STATUSES.APPROVED);

    const notifCount = await Notification.countDocuments({ userId: buyerId });
    assert.ok(notifCount >= 1);

    // 8. Re-login with SAME credentials -> both BUYER & SELLER privileges available
    const relogin = await request(app).post('/api/auth/login').send({
      email: 'prince@example.com',
      password: 'Password123',
    });
    assert.equal(relogin.status, 200);
    token = relogin.body.data.accessToken;
    assert.equal(relogin.body.data.user.sellerStatus, SELLER_STATUSES.APPROVED);
    assert.ok(relogin.body.data.user.roles.includes(USER_ROLES.BUYER));
    assert.ok(relogin.body.data.user.roles.includes(USER_ROLES.SELLER));

    // Switch activeRole -> SELLER cleanly via backend
    const switchToSeller = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${token}`)
      .send({ activeRole: USER_ROLES.SELLER });
    assert.equal(switchToSeller.status, 200);
    token = switchToSeller.body.data.accessToken;
    assert.equal(switchToSeller.body.data.user.activeRole, USER_ROLES.SELLER);

    // Seller Dashboard and listing creation now work!
    const sellerDashOk = await request(app)
      .get('/api/seller/dashboard')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(sellerDashOk.status, 200);

    const createListingOk = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'MacBook Pro M2 16GB Verified Listing',
        brand: 'Apple',
        model: 'MacBook Pro M2',
        category: 'Computers & Laptops',
        subcategory: 'Laptops',
        description: 'Gently used MacBook Pro with original charger and invoice.',
        condition: 'Like New',
        price: 89000,
        images: [{ url: '/uploads/listings/placeholder.jpg', isCover: true, order: 0 }],
        location: { state: 'Madhya Pradesh', city: 'Indore', area: 'Vijay Nagar', pincode: '452010' },
        action: 'DRAFT',
      });
    assert.equal(createListingOk.status, 201);

    // Buyer functionality STILL works while activeRole is SELLER and after switching back to BUYER
    const wishlistWhileSeller = await request(app)
      .get('/api/customer/wishlist')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(wishlistWhileSeller.status, 200);

    const switchToBuyer = await request(app)
      .post('/api/users/switch-role')
      .set('Authorization', `Bearer ${token}`)
      .send({ activeRole: USER_ROLES.BUYER });
    assert.equal(switchToBuyer.status, 200);
    token = switchToBuyer.body.data.accessToken;
    assert.equal(switchToBuyer.body.data.user.activeRole, USER_ROLES.BUYER);

    const buyerDash2 = await request(app)
      .get('/api/users/buyer-dashboard')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(buyerDash2.status, 200);

    // 9. Suspend approved seller -> Seller access revoked immediately, Buyer access preserved
    const suspendRes = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/suspend`)
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`)
      .send({ suspended: true, reason: 'Temporary verification audit' });
    assert.equal(suspendRes.status, 200);

    const dbUserSuspended = await User.findById(buyerId);
    assert.equal(dbUserSuspended.sellerStatus, SELLER_STATUSES.SUSPENDED);
    assert.equal(dbUserSuspended.activeRole, USER_ROLES.BUYER);
    assert.ok(dbUserSuspended.roles.includes(USER_ROLES.BUYER));

    const suspendedDash = await request(app)
      .get('/api/seller/dashboard')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(suspendedDash.status, 403);

    const suspendedSwitch = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${token}`)
      .send({ activeRole: USER_ROLES.SELLER });
    assert.equal(suspendedSwitch.status, 403);

    const buyerDashStillWorks = await request(app)
      .get('/api/users/buyer-dashboard')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(buyerDashStillWorks.status, 200);
  });

  // Yeh test case 'handles seller application rejection with reason, preserves BUYER role, records full ' functionality test karne se related hai
  it('handles seller application rejection with reason, preserves BUYER role, records full history, and allows re-application', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Meera Kapoor',
      email: 'meera@example.com',
      phone: '9826099988',
      password: 'Password123',
      location: { city: 'Bhopal', state: 'Madhya Pradesh', pincode: '462001' },
    });
    const buyerToken = reg.body.data.accessToken;
    const buyerId = reg.body.data.user.id;

    const verifyAdmin = await createAdminUserWithPermissions('admin-reject@example.com', [
      'VERIFY_SELLERS',
    ]);

    const applyRes = await request(app)
      .post('/api/seller/apply')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        fullName: 'Meera Kapoor',
        mobile: '9826099988',
        email: 'meera@example.com',
        sellerType: 'INDIVIDUAL',
        address: '15 Arera Colony',
        city: 'Bhopal',
        state: 'Madhya Pradesh',
        pincode: '462001',
        documentType: 'PAN',
        documentNumber: 'PQRSX9876K',
        acceptTerms: true,
      });
    assert.equal(applyRes.status, 201);
    const sellerProfileId = applyRes.body.data.seller.id || applyRes.body.data.seller._id;

    // Admin rejects with clear reason
    const rejectRes = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/reject`)
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`)
      .send({ reason: 'Uploaded PAN number could not be matched cleanly', resubmissionAllowed: true });
    assert.equal(rejectRes.status, 200);

    const dbUserRejected = await User.findById(buyerId);
    assert.equal(dbUserRejected.sellerStatus, SELLER_STATUSES.REJECTED);
    assert.deepEqual(dbUserRejected.roles, [USER_ROLES.BUYER]);
    assert.equal(dbUserRejected.activeRole, USER_ROLES.BUYER);

    // Rejected seller cannot access Seller Dashboard or create listing
    const deniedDash = await request(app)
      .get('/api/users/seller-dashboard')
      .set('Authorization', `Bearer ${buyerToken}`);
    assert.equal(deniedDash.status, 403);

    // Rejected seller can view rejection reason & re-apply
    const meStatus = await request(app)
      .get('/api/seller/applications/me')
      .set('Authorization', `Bearer ${buyerToken}`);
    assert.equal(meStatus.status, 200);
    assert.equal(meStatus.body.data.application.verificationStatus, SELLER_STATUSES.REJECTED);
    assert.match(meStatus.body.data.application.rejectionReason, /PAN/);

    const reapplyRes = await request(app)
      .post('/api/seller/apply')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        fullName: 'Meera Kapoor',
        mobile: '9826099988',
        email: 'meera@example.com',
        sellerType: 'INDIVIDUAL',
        address: '15 Arera Colony',
        city: 'Bhopal',
        state: 'Madhya Pradesh',
        pincode: '462001',
        documentType: 'PAN',
        documentNumber: 'PQRSX9999K',
        acceptTerms: true,
      });
    assert.equal(reapplyRes.status, 201);
    assert.equal(reapplyRes.body.data.user.sellerStatus, SELLER_STATUSES.PENDING_VERIFICATION);

    const dbApp = await SellerApplication.findOne({ user: buyerId });
    assert.ok(dbApp.history.length >= 3);
    assert.equal(dbApp.verificationStatus, SELLER_STATUSES.PENDING_VERIFICATION);
  });

  // @desc    Verify wishlist read & favourite toggle succeed without 403 across ADMIN/SUPER_ADMIN roles while buyer-only routes stay guarded
  // @layer   Integration Test
  // @access  Test Suite
  // Ye test ensure karta hai ki ADMIN aur SUPER_ADMIN wishlist fetch/toggle par 403 error na paayein jabki baaki BUYER-only customer routes protected rahein.
  it('allows ADMIN and SUPER_ADMIN wishlist fetch and toggle without 403 while keeping buyer-only customer routes protected', async () => {
    const adminAuth = await createAdminUserWithPermissions(
      'wish-admin@example.com',
      [],
      USER_ROLES.ADMIN
    );
    const superAuth = await createAdminUserWithPermissions(
      'wish-super@example.com',
      [],
      USER_ROLES.SUPER_ADMIN
    );

    const listing = await Listing.create({
      sellerId: superAuth.user.id,
      title: 'Sony WH-1000XM5 Wireless Headphones',
      category: 'Electronics',
      description: 'Mint condition noise-cancelling headphones with original case.',
      condition: 'Like New',
      price: 18500,
      status: 'ACTIVE',
      location: { city: 'Indore', state: 'Madhya Pradesh' },
    });

    // Unauthenticated wishlist read returns 401
    const anonWishlist = await request(app).get('/api/customer/wishlist');
    assert.equal(anonWishlist.status, 401);

    // ADMIN can toggle favourite and read wishlist (200, never 403)
    const adminToggle = await request(app)
      .post(`/api/listings/${listing._id}/favourite`)
      .set('Authorization', `Bearer ${adminAuth.accessToken}`);
    assert.equal(adminToggle.status, 200);
    assert.equal(adminToggle.body.data.favourited, true);

    const adminWishlist = await request(app)
      .get('/api/customer/wishlist')
      .set('Authorization', `Bearer ${adminAuth.accessToken}`);
    assert.equal(adminWishlist.status, 200);
    assert.equal(adminWishlist.body.data.items.length, 1);
    assert.equal(adminWishlist.body.data.items[0]._id, listing._id.toString());

    // SUPER_ADMIN can toggle favourite and read wishlist (200, never 403)
    const superToggle = await request(app)
      .post(`/api/listings/${listing._id}/favourite`)
      .set('Authorization', `Bearer ${superAuth.accessToken}`);
    assert.equal(superToggle.status, 200);
    assert.equal(superToggle.body.data.favourited, true);

    const superWishlist = await request(app)
      .get('/api/customer/wishlist')
      .set('Authorization', `Bearer ${superAuth.accessToken}`);
    assert.equal(superWishlist.status, 200);
    assert.equal(superWishlist.body.data.items.length, 1);

    // Buyer-only endpoints on /api/customer still enforce BUYER role (403 for pure ADMIN)
    const buyerOnlyRoute = await request(app)
      .get('/api/customer/seller-status')
      .set('Authorization', `Bearer ${adminAuth.accessToken}`);
    assert.equal(buyerOnlyRoute.status, 403);
  });

  // @desc    Verify Admin request-info (DOCUMENTS_REQUIRED), date range filtering, unauthorized admin block, and applicant resubmission
  // @layer   Integration Test
  // @access  Test Suite
  // Ye test ensure karta hai ki Admin extra info request kar sake, date filter chale, unauthorized admin 403 mile, aur customer resubmit karke approve ho sake.
  it('supports Admin request-info (DOCUMENTS_REQUIRED), submission date filtering, unauthorized admin guard & resubmission', async () => {
    const buyerReg = await request(app).post('/api/auth/register').send({
      name: 'Rohan Sharma',
      email: 'rohan.reqinfo@example.com',
      phone: '9826055544',
      password: 'Password123',
      location: { city: 'Ujjain', state: 'Madhya Pradesh', pincode: '456001' },
    });
    assert.equal(buyerReg.status, 201);
    const buyerToken = buyerReg.body.data.accessToken;
    const buyerId = buyerReg.body.data.user.id;

    // Self role manipulation blocked
    const selfPromoteRes = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ roles: ['BUYER', 'SELLER'], sellerStatus: 'APPROVED', activeRole: 'SELLER' });
    assert.equal(selfPromoteRes.status, 403);

    const applyRes = await request(app)
      .post('/api/seller/apply')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        fullName: 'Rohan Sharma',
        mobile: '9826055544',
        email: 'rohan.reqinfo@example.com',
        sellerType: 'BUSINESS',
        businessName: 'Sharma Electronics',
        address: '21 Freeganj',
        city: 'Ujjain',
        state: 'Madhya Pradesh',
        pincode: '456001',
        documentType: 'PAN',
        documentNumber: 'ABCDE7788K',
        acceptTerms: true,
      });
    assert.equal(applyRes.status, 201);
    const sellerProfileId = applyRes.body.data.seller.id || applyRes.body.data.seller._id;

    // Admin WITHOUT VERIFY_SELLERS permission must be denied (403)
    const readOnlyAdmin = await createAdminUserWithPermissions(
      'readonly-admin@example.com',
      ['READ_ONLY'],
      USER_ROLES.ADMIN
    );
    const unauthorizedReqInfo = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/request-info`)
      .set('Authorization', `Bearer ${readOnlyAdmin.accessToken}`)
      .send({ reason: 'Please upload GST certificate copy' });
    assert.equal(unauthorizedReqInfo.status, 403);

    // Authorized Admin requests additional info (DOCUMENTS_REQUIRED)
    const verifyAdmin = await createAdminUserWithPermissions(
      'verify-reqinfo@example.com',
      ['VERIFY_SELLERS'],
      USER_ROLES.ADMIN
    );
    const reqInfoRes = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/request-info`)
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`)
      .send({ reason: 'Upload clear shop address bill and GSTIN proof' });
    assert.equal(reqInfoRes.status, 200);
    assert.equal(reqInfoRes.body.data.seller.verificationStatus, 'DOCUMENTS_REQUIRED');

    // Date range & status filtering on /api/admin/sellers works
    const todayIso = new Date().toISOString().slice(0, 10);
    const filteredList = await request(app)
      .get('/api/admin/sellers')
      .query({ status: 'DOCUMENTS_REQUIRED', fromDate: todayIso, toDate: todayIso })
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`);
    assert.equal(filteredList.status, 200);
    assert.ok(filteredList.body.data.sellers.some((s) => s._id === sellerProfileId));

    const futureList = await request(app)
      .get('/api/admin/sellers')
      .query({ status: 'DOCUMENTS_REQUIRED', fromDate: '2099-01-01', toDate: '2099-01-02' })
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`);
    assert.equal(futureList.status, 200);
    assert.equal(futureList.body.data.sellers.length, 0);

    // Customer submits updated documents while in DOCUMENTS_REQUIRED -> allowed cleanly
    const resubmitDocRes = await request(app)
      .post('/api/seller/apply')
      .set('Authorization', `Bearer ${buyerToken}`)
      .field('fullName', 'Rohan Sharma')
      .field('mobile', '9826055544')
      .field('email', 'rohan.reqinfo@example.com')
      .field('sellerType', 'BUSINESS')
      .field('businessName', 'Sharma Electronics')
      .field('address', '21 Freeganj')
      .field('city', 'Ujjain')
      .field('state', 'Madhya Pradesh')
      .field('pincode', '456001')
      .field('documentType', 'GSTIN')
      .field('documentNumber', '23ABCDE7788K1Z5')
      .field('gstNumber', '23ABCDE7788K1Z5')
      .field('acceptTerms', 'true')
      .attach('document', TINY_PNG, 'gst.png');
    assert.equal(resubmitDocRes.status, 201);
    assert.equal(resubmitDocRes.body.data.seller.verificationStatus, 'PENDING');

    const notif = await Notification.findOne({
      userId: buyerId,
      title: /Additional information required/i,
    });
    assert.ok(notif);
  });

  // @desc    Verify old seller-panel JWT blocked after suspension, account-wide BLOCKED invalidates tokenVersion & password reset revokes old JWTs
  // @layer   Integration Test
  // @access  Test Suite
  // Ye test confirm karta hai ki seller-only suspension par buyer access bacha rahe, jabki BLOCKED ya password reset par saare purane JWT turant reject hon.
  it('blocks stale seller JWT on seller-only SUSPENDED while tokenVersion invalidates old JWTs on BLOCKED and password reset', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Vikram Joshi',
      email: 'vikram.token@example.com',
      phone: '9826077766',
      password: 'Password123',
      location: { city: 'Ratlam', state: 'Madhya Pradesh', pincode: '457001' },
    });
    assert.equal(reg.status, 201);
    const oldBuyerToken = reg.body.data.accessToken;
    const userId = reg.body.data.user.id;

    // Password reset bumps tokenVersion -> pre-existing oldBuyerToken must fail with 401
    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'vikram.token@example.com' });
    assert.equal(forgotRes.status, 200);
    const resetRes = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: forgotRes.body.data.resetToken, password: 'NewPassword456' });
    assert.equal(resetRes.status, 200);

    const staleAfterReset = await request(app)
      .get('/api/users/buyer-dashboard')
      .set('Authorization', `Bearer ${oldBuyerToken}`);
    assert.equal(staleAfterReset.status, 401);

    // Fresh login succeeds -> Become a Seller -> Admin approves -> switch to SELLER panel token
    const freshLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'vikram.token@example.com', password: 'NewPassword456' });
    assert.equal(freshLogin.status, 200);
    const buyerSessionToken = freshLogin.body.data.accessToken;

    const applyRes = await request(app)
      .post('/api/seller/apply')
      .set('Authorization', `Bearer ${buyerSessionToken}`)
      .send({
        fullName: 'Vikram Joshi',
        mobile: '9826077766',
        email: 'vikram.token@example.com',
        sellerType: 'INDIVIDUAL',
        address: 'Station Road',
        city: 'Ratlam',
        state: 'Madhya Pradesh',
        pincode: '457001',
        documentType: 'PAN',
        documentNumber: 'WXYZP1234L',
        acceptTerms: true,
      });
    assert.equal(applyRes.status, 201);
    const sellerProfileId = applyRes.body.data.seller.id || applyRes.body.data.seller._id;

    const verifyAdmin = await createAdminUserWithPermissions(
      'block-admin@example.com',
      ['VERIFY_SELLERS', 'MANAGE_USERS'],
      USER_ROLES.ADMIN
    );
    const approveRes = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/approve`)
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`)
      .send({ isVerifiedSeller: true });
    assert.equal(approveRes.status, 200);

    const switchRes = await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${buyerSessionToken}`)
      .send({ activeRole: USER_ROLES.SELLER });
    assert.equal(switchRes.status, 200);
    const capturedSellerJwt = switchRes.body.data.accessToken;

    // Seller-only suspension: stale SELLER JWT blocked from ALL seller endpoints (403) while Buyer endpoints still return 200
    const suspendSellerOnly = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/suspend`)
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`)
      .send({ suspended: true, blocked: false, reason: 'Seller KYC audit hold' });
    assert.equal(suspendSellerOnly.status, 200);

    const staleSellerDash = await request(app)
      .get('/api/seller/dashboard')
      .set('Authorization', `Bearer ${capturedSellerJwt}`);
    assert.equal(staleSellerDash.status, 403);

    const staleSellerProfile = await request(app)
      .get('/api/seller/profile')
      .set('Authorization', `Bearer ${capturedSellerJwt}`);
    assert.equal(staleSellerProfile.status, 403);

    const buyerStillOk = await request(app)
      .get('/api/users/buyer-dashboard')
      .set('Authorization', `Bearer ${buyerSessionToken}`);
    assert.equal(buyerStillOk.status, 200);

    // Account-wide BLOCKED: sets isActive=false, sellerStatus=BLOCKED, increments tokenVersion -> old JWT rejected immediately on BOTH Buyer & Seller
    const blockAccount = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/suspend`)
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`)
      .send({ suspended: true, blocked: true, reason: 'Severe fraud violation' });
    assert.equal(blockAccount.status, 200);

    const dbBlocked = await User.findById(userId);
    assert.equal(dbBlocked.isActive, false);
    assert.equal(dbBlocked.sellerStatus, SELLER_STATUSES.BLOCKED);
    assert.ok(dbBlocked.tokenVersion >= 2);

    const blockedBuyerCall = await request(app)
      .get('/api/users/buyer-dashboard')
      .set('Authorization', `Bearer ${buyerSessionToken}`);
    assert.ok([401, 403].includes(blockedBuyerCall.status));

    const blockedRelogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'vikram.token@example.com', password: 'NewPassword456' });
    assert.equal(blockedRelogin.status, 403);

    // Admin reactivates -> account restores both Buyer + Seller privileges cleanly on fresh login
    const reactivateRes = await request(app)
      .patch(`/api/admin/sellers/${sellerProfileId}/reactivate`)
      .set('Authorization', `Bearer ${verifyAdmin.accessToken}`)
      .send({ reason: 'Audit cleared' });
    assert.equal(reactivateRes.status, 200);

    const reloginAfterReactivate = await request(app)
      .post('/api/auth/login')
      .send({ email: 'vikram.token@example.com', password: 'NewPassword456' });
    assert.equal(reloginAfterReactivate.status, 200);
    assert.equal(reloginAfterReactivate.body.data.user.sellerStatus, SELLER_STATUSES.APPROVED);
  });
});
