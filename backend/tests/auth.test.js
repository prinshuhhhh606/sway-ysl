import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_phase_1_verification';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_for_phase_1_verification';

const { default: app } = await import('../src/app.js');
const { User, USER_ROLES } = await import('../src/models/User.js');
const { AdminRole } = await import('../src/models/AdminRole.js');
const { AuditLog } = await import('../src/models/AuditLog.js');

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27099;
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

    const timer = setTimeout(() => {
      reject(new Error('Timed out waiting for local mongod to start'));
    }, 15000);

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

    proc.on('exit', (code) => {
      if (code !== null && code !== 0) {
        clearTimeout(timer);
        reject(new Error(`mongod exited with code ${code}`));
      }
    });
  });
}

// Yeh test lifecycle hook (before) database aur server test setup/cleanup se related hai
before(async () => {
  let uri = process.env.TEST_MONGO_URI;
  if (!uri && fs.existsSync(SYSTEM_MONGOD)) {
    tempDbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'voicemarket-mongo-'));
    mongodProcess = await startLocalMongod(tempDbPath, TEST_PORT);
    uri = `mongodb://127.0.0.1:${TEST_PORT}/voicemarket_test`;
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
      // Ignore Windows file lock if process is still releasing handle
    }
  }
});

// Yeh test lifecycle hook (beforeEach) database aur server test setup/cleanup se related hai
beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    AdminRole.deleteMany({}),
    AuditLog.deleteMany({}),
  ]);
});

// Yeh test suite 'Module 1 — Unified Auth, 4-Panel RBAC & Super Admin Governance' module behaviors verify karne se related hai
describe('Module 1 — Unified Auth, 4-Panel RBAC & Super Admin Governance', () => {
  // Yeh test case 'GET / returns service status ok' functionality test karne se related hai
  it('GET / returns service status ok', async () => {
    const res = await request(app).get('/');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.status, 'ok');
  });

  // Yeh test case 'GET /api returns API status' functionality test karne se related hai
  it('GET /api returns API status', async () => {
    const res = await request(app).get('/api');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
  });

  // Yeh test case 'GET /api/health returns service status ok' functionality test karne se related hai
  it('GET /api/health returns service status ok', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.status, 'ok');
  });

  // Yeh test case 'registers a unified USER, blocks duplicate email, and never exposes password' functionality test karne se related hai
  it('registers a unified USER, blocks duplicate email, and never exposes password', async () => {
    const payload = {
      name: 'Aarav Patel',
      email: 'aarav@example.com',
      phone: '9876543210',
      password: 'Password123',
      location: { city: 'Indore', state: 'MP' },
    };

    const res = await request(app).post('/api/auth/register').send(payload);
    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.ok(res.body.data.accessToken);
    assert.equal(res.body.data.user.email, 'aarav@example.com');
    assert.deepEqual(res.body.data.user.roles, ['BUYER']);
    assert.equal(res.body.data.user.role, 'BUYER');
    assert.equal(res.body.data.user.password, undefined);

    const dup = await request(app).post('/api/auth/register').send(payload);
    assert.equal(dup.status, 409);
  });

  // Yeh test case 'accepts six-character passwords and rejects shorter passwords' functionality test karne se related hai
  it('accepts six-character passwords and rejects shorter passwords', async () => {
    const tooShort = await request(app).post('/api/auth/register').send({
      name: 'Short Password',
      email: 'short@example.com',
      password: 'Abc12',
    });
    assert.equal(tooShort.status, 400);

    const valid = await request(app).post('/api/auth/register').send({
      name: 'Six Character',
      email: 'six@example.com',
      password: 'Abc123',
    });
    assert.equal(valid.status, 201);
  });

  // Yeh test case 'returns no content when restoring a session without a refresh cookie' functionality test karne se related hai
  it('returns no content when restoring a session without a refresh cookie', async () => {
    const res = await request(app).post('/api/auth/refresh');
    assert.equal(res.status, 204);
  });

  // Yeh test case 'rejects self-registration as ADMIN or SUPER_ADMIN' functionality test karne se related hai
  it('rejects self-registration as ADMIN or SUPER_ADMIN', async () => {
    const resAdmin = await request(app).post('/api/auth/register').send({
      name: 'Fake Admin',
      email: 'fakeadmin@example.com',
      password: 'Password123',
      role: 'ADMIN',
    });
    assert.equal(resAdmin.status, 400);

    const resSuper = await request(app).post('/api/auth/register').send({
      name: 'Fake Super',
      email: 'fakesuper@example.com',
      password: 'Password123',
      role: 'SUPER_ADMIN',
    });
    assert.equal(resSuper.status, 400);
  });

  // Yeh test case 'logs in, fetches /me, and rotates refresh tokens' functionality test karne se related hai
  it('logs in, fetches /me, and rotates refresh tokens', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Priya Verma',
      email: 'priya@example.com',
      password: 'Password123',
    });

    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'priya@example.com',
      password: 'Password123',
    });
    assert.equal(loginRes.status, 200);
    const token = loginRes.body.data.accessToken;
    const cookies = loginRes.headers['set-cookie'];
    assert.ok(cookies && cookies.some((c) => c.startsWith('refreshToken=')));

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(meRes.status, 200);
    assert.deepEqual(meRes.body.data.user.roles, ['BUYER']);
    assert.equal(meRes.body.data.user.role, 'BUYER');

    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookies);
    assert.equal(refreshRes.status, 200);
    assert.ok(refreshRes.body.data.accessToken);

    const replayRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookies);
    assert.equal(replayRes.status, 401);
  });

  // Yeh test case 'allows BUYER in buyer-dashboard, blocks unapproved seller/admin/super-admin dashboard' functionality test karne se related hai
  it('allows BUYER in buyer-dashboard, blocks unapproved seller/admin/super-admin dashboards', async () => {
    const userReg = await request(app).post('/api/auth/register').send({
      name: 'Unified User',
      email: 'user1@example.com',
      password: 'Password123',
    });
    const userToken = userReg.body.data.accessToken;

    const basicDashRes = await request(app)
      .get('/api/users/buyer-dashboard')
      .set('Authorization', `Bearer ${userToken}`);
    assert.equal(basicDashRes.status, 200);
    assert.equal(basicDashRes.body.data.overview, undefined);

    const fullDashRes = await request(app)
      .get('/api/users/buyer-dashboard?full=1&city=Indore')
      .set('Authorization', `Bearer ${userToken}`);
    assert.equal(fullDashRes.status, 200);
    assert.ok(fullDashRes.body.data.summary);
    assert.ok(fullDashRes.body.data.overview);
    assert.ok(Array.isArray(fullDashRes.body.data.overview.conversations));
    assert.ok(Array.isArray(fullDashRes.body.data.overview.offers));
    assert.ok(Array.isArray(fullDashRes.body.data.overview.orders));
    assert.ok(Array.isArray(fullDashRes.body.data.overview.notifications));
    assert.ok(Array.isArray(fullDashRes.body.data.overview.wishlist));
    assert.ok(Array.isArray(fullDashRes.body.data.overview.recentlyViewed));
    assert.ok(Array.isArray(fullDashRes.body.data.overview.recommendations));
    assert.equal(
      (await request(app).get('/api/users/seller-dashboard').set('Authorization', `Bearer ${userToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).get('/api/users/admin-dashboard').set('Authorization', `Bearer ${userToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).get('/api/super-admin/overview').set('Authorization', `Bearer ${userToken}`)).status,
      403
    );
  });

  // Yeh test case 'lets SUPER_ADMIN create/suspend ADMIN accounts and logs audit events' functionality test karne se related hai
  it('lets SUPER_ADMIN create/suspend ADMIN accounts and logs audit events', async () => {
    await User.create({
      name: 'Root Super Admin',
      email: 'super@example.com',
      password: 'Password123',
      role: USER_ROLES.SUPER_ADMIN,
      isVerified: true,
    });

    const superLogin = await request(app).post('/api/auth/login').send({
      email: 'super@example.com',
      password: 'Password123',
    });
    const superToken = superLogin.body.data.accessToken;

    const createAdminRes = await request(app)
      .post('/api/super-admin/admins')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: 'Moderator One',
        email: 'mod1@example.com',
        password: 'Admin1',
        permissions: ['MODERATE_LISTINGS', 'MANAGE_REPORTS'],
      });

    assert.equal(createAdminRes.status, 201);
    const adminId = createAdminRes.body.data.admin.id;
    assert.deepEqual(createAdminRes.body.data.admin.permissions, [
      'MODERATE_LISTINGS',
      'MANAGE_REPORTS',
    ]);

    // Admin can access admin-dashboard but NOT super-admin routes
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'mod1@example.com',
      password: 'Admin1',
    });
    const adminToken = adminLogin.body.data.accessToken;

    assert.equal(
      (await request(app).get('/api/users/admin-dashboard').set('Authorization', `Bearer ${adminToken}`)).status,
      200
    );
    assert.equal(
      (await request(app).get('/api/super-admin/admins').set('Authorization', `Bearer ${adminToken}`)).status,
      403
    );

    // Super Admin suspends Admin -> Admin's subsequent API call is blocked (403)
    const suspendRes = await request(app)
      .patch(`/api/super-admin/admins/${adminId}/access`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ isActive: false });
    assert.equal(suspendRes.status, 200);
    assert.equal(suspendRes.body.data.admin.isActive, false);

    const blockedAdminCall = await request(app)
      .get('/api/users/admin-dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(blockedAdminCall.status, 403);

    const auditRes = await request(app)
      .get('/api/super-admin/audit-logs')
      .set('Authorization', `Bearer ${superToken}`);
    assert.equal(auditRes.status, 200);
    assert.equal(auditRes.body.data.items.length, 2);
  });

  // Yeh test case 'validates POST /api/super-admin/admins payloads and defaults blank roleTitle cleanly' functionality test karne se related hai
  it('validates POST /api/super-admin/admins payloads and defaults blank roleTitle cleanly', async () => {
    await User.create({
      name: 'Root Super Admin',
      email: 'super.val@example.com',
      password: 'Password123',
      role: USER_ROLES.SUPER_ADMIN,
      isVerified: true,
    });

    const superLogin = await request(app).post('/api/auth/login').send({
      email: 'super.val@example.com',
      password: 'Password123',
    });
    const superToken = superLogin.body.data.accessToken;

    const weakPassRes = await request(app)
      .post('/api/super-admin/admins')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: 'Moderator Two',
        email: 'mod2@example.com',
        password: 'admin123',
        permissions: ['MODERATE_LISTINGS'],
      });
    assert.equal(weakPassRes.status, 400);
    assert.equal(weakPassRes.body.message, 'Password must include an uppercase letter');

    const shortNameRes = await request(app)
      .post('/api/super-admin/admins')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: 'A',
        email: 'mod2@example.com',
        password: 'Password123',
        permissions: ['MODERATE_LISTINGS'],
      });
    assert.equal(shortNameRes.status, 400);
    assert.equal(shortNameRes.body.message, 'Name must be at least 2 characters');

    const blankRoleTitleRes = await request(app)
      .post('/api/super-admin/admins')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: 'Moderator Two',
        email: 'mod2@example.com',
        roleTitle: '   ',
        password: 'Password123',
        permissions: ['MODERATE_LISTINGS'],
      });
    assert.equal(blankRoleTitleRes.status, 201);
    assert.equal(blankRoleTitleRes.body.data.admin.roleTitle, 'Admin');
  });

  // Yeh test case 'completes forgot-password and reset-password flow' functionality test karne se related hai
  it('completes forgot-password and reset-password flow', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Reset User',
      email: 'reset@example.com',
      password: 'Password123',
    });

    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'reset@example.com' });
    assert.equal(forgotRes.status, 200);
    const resetToken = forgotRes.body.data.resetToken;
    assert.ok(resetToken);

    const resetRes = await request(app).post('/api/auth/reset-password').send({
      token: resetToken,
      password: 'Reset1',
    });
    assert.equal(resetRes.status, 200);

    const newLogin = await request(app).post('/api/auth/login').send({
      email: 'reset@example.com',
      password: 'Reset1',
    });
    assert.equal(newLogin.status, 200);
  });

  // Yeh test case 'updates user profile and strips NoSQL operators' functionality test karne se related hai
  it('updates user profile and strips NoSQL operators', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Profile User',
      email: 'profile@example.com',
      password: 'Password123',
    });
    const token = reg.body.data.accessToken;

    const updateRes = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Updated Name',
        $set: { role: 'SUPER_ADMIN' },
        location: { city: 'Bhopal', state: 'MP' },
      });

    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.user.name, 'Updated Name');
    assert.deepEqual(updateRes.body.data.user.roles, ['BUYER']);
    assert.equal(updateRes.body.data.user.role, 'BUYER');
    assert.equal(updateRes.body.data.user.location.city, 'Bhopal');
  });

  it('rejects expired/wrong-type refresh tokens, logs out even with expired access token, handles concurrent refresh atomically & preserves multi-role panel across refresh', async () => {
    // 1. Missing refresh cookie -> 204 No Content cleanly
    const missingCookieRes = await request(app).post('/api/auth/refresh');
    assert.equal(missingCookieRes.status, 204);

    // 2. Register buyer -> validate expired & wrong-type JWTs on /api/auth/refresh
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Refresh Guard User',
      email: 'refresh.guard@example.com',
      password: 'Password123',
    });
    assert.equal(reg.status, 201);
    const userId = reg.body.data.user.id;
    const initialCookies = reg.headers['set-cookie'];

    const expiredRefresh = jwt.sign(
      { sub: userId, type: 'refresh', jti: 'expired-jti', tv: 0 },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: -10 }
    );
    const expiredRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', [`refreshToken=${expiredRefresh}`]);
    assert.equal(expiredRes.status, 401);
    assert.ok(expiredRes.headers['set-cookie']?.some((c) => c.startsWith('refreshToken=;')));

    const wrongTypeJwt = jwt.sign(
      { sub: userId, type: 'access', jti: 'wrong-type-jti', tv: 0 },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: '7d' }
    );
    const wrongTypeRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', [`refreshToken=${wrongTypeJwt}`]);
    assert.equal(wrongTypeRes.status, 401);

    // 3. Concurrent duplicate refresh race -> atomic single winner (200) and loser rejected (401)
    const [raceA, raceB] = await Promise.all([
      request(app).post('/api/auth/refresh').set('Cookie', initialCookies),
      request(app).post('/api/auth/refresh').set('Cookie', initialCookies),
    ]);
    assert.deepEqual([raceA.status, raceB.status].sort(), [200, 401]);

    // 4. Fresh login -> logout with expired access token still clears DB session & cookie
    const relogin = await request(app).post('/api/auth/login').send({
      email: 'refresh.guard@example.com',
      password: 'Password123',
    });
    assert.equal(relogin.status, 200);
    const reloginCookies = relogin.headers['set-cookie'];

    const expiredAccess = jwt.sign(
      { sub: userId, roles: ['BUYER'], role: 'BUYER', tv: 0 },
      process.env.JWT_SECRET,
      { expiresIn: -10 }
    );
    const logoutWithExpiredAccess = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${expiredAccess}`)
      .set('Cookie', reloginCookies);
    assert.equal(logoutWithExpiredAccess.status, 200);
    assert.ok(
      logoutWithExpiredAccess.headers['set-cookie']?.some((c) => c.startsWith('refreshToken=;'))
    );

    const dbUserAfterLogout = await User.findById(userId).select('+refreshTokenHash');
    assert.equal(dbUserAfterLogout.refreshTokenHash, null);

    const refreshAfterLogout = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', reloginCookies);
    assert.equal(refreshAfterLogout.status, 401);

    // 5. Role & panel preservation across refresh for APPROVED SELLER + ADMIN + SUPER_ADMIN
    await User.updateOne(
      { _id: userId },
      {
        $set: {
          roles: ['BUYER', 'SELLER'],
          activeRole: 'SELLER',
          activePanel: 'SELLER',
          sellerStatus: 'APPROVED',
        },
      }
    );
    const sellerLogin = await request(app).post('/api/auth/login').send({
      email: 'refresh.guard@example.com',
      password: 'Password123',
    });
    assert.equal(sellerLogin.status, 200);
    await User.updateOne(
      { _id: userId },
      { $set: { activeRole: 'SELLER', activePanel: 'SELLER', sellerStatus: 'APPROVED' } }
    );
    const sellerRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', sellerLogin.headers['set-cookie']);
    assert.equal(sellerRefresh.status, 200);
    assert.equal(sellerRefresh.body.data.user.activePanel, 'SELLER');
    assert.deepEqual(sellerRefresh.body.data.user.roles, ['BUYER', 'SELLER']);

    await User.create({
      name: 'Refresh Admin Check',
      email: 'refresh.admin@example.com',
      password: 'Password123',
      roles: ['BUYER', 'ADMIN'],
      role: 'ADMIN',
      isVerified: true,
    });
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'refresh.admin@example.com',
      password: 'Password123',
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.body.data.user.activeRole, 'ADMIN');
    const adminRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', adminLogin.headers['set-cookie']);
    assert.equal(adminRefresh.status, 200);
    assert.equal(adminRefresh.body.data.user.activeRole, 'ADMIN');
  });

  it('validates JWT_SECRET, JWT_REFRESH_SECRET, aliases, entropy strength & production MONGO_URI without leaking secrets', async () => {
    const crypto = await import('node:crypto');
    const { validateAndBuildEnv } = await import('../src/config/env.js');

    const strongAccess = crypto.randomBytes(32).toString('hex');
    const strongRefresh = crypto.randomBytes(32).toString('base64');
    const validProdEnv = {
      NODE_ENV: 'production',
      MONGO_URI: 'mongodb+srv://appuser:apppass@cluster0.mongodb.net/swayysldb',
      JWT_SECRET: `  ${strongAccess}  `,
      JWT_REFRESH_SECRET: strongRefresh,
      JWT_EXPIRES_IN: '15m',
      JWT_REFRESH_EXPIRES_IN: '7d',
    };

    const parsed = validateAndBuildEnv(validProdEnv);
    assert.equal(parsed.jwtSecret, strongAccess);
    assert.equal(parsed.jwtRefreshSecret, strongRefresh);
    assert.equal(parsed.jwtExpiresIn, '15m');
    assert.equal(parsed.jwtRefreshExpiresIn, '7d');

    // Missing JWT_SECRET must fail safely and never include secret values
    assert.throws(
      () => validateAndBuildEnv({ ...validProdEnv, JWT_SECRET: '' }),
      /Missing required environment variable: JWT_SECRET/
    );
    assert.throws(
      () => validateAndBuildEnv({ ...validProdEnv, JWT_REFRESH_SECRET: undefined }),
      /Missing required environment variable: JWT_REFRESH_SECRET/
    );

    // Reject placeholders, short secrets, low diversity, and identical production secrets without echoing secret text
    const badPlaceholder = 'replace_with_strong_random_secret_min_32_chars';
    assert.throws(
      () => validateAndBuildEnv({ ...validProdEnv, JWT_SECRET: badPlaceholder }),
      (err) => /Insecure placeholder/.test(err.message) && !err.message.includes(badPlaceholder)
    );

    const shortSecret = 'short_key_12345';
    assert.throws(
      () => validateAndBuildEnv({ ...validProdEnv, JWT_SECRET: shortSecret }),
      (err) => /at least 32 characters/.test(err.message) && !err.message.includes(shortSecret)
    );

    const repeatedSecret = 'z'.repeat(48);
    assert.throws(
      () => validateAndBuildEnv({ ...validProdEnv, JWT_SECRET: repeatedSecret }),
      (err) => /character diversity/.test(err.message) && !err.message.includes(repeatedSecret)
    );

    assert.throws(
      () => validateAndBuildEnv({ ...validProdEnv, JWT_REFRESH_SECRET: strongAccess }),
      /must be different secrets in production/
    );

    // Compatible alias support (JWT_ACCESS_SECRET, ACCESS_TOKEN_EXPIRES, REFRESH_TOKEN_EXPIRES)
    const viaAliases = validateAndBuildEnv({
      NODE_ENV: 'production',
      MONGO_URI: validProdEnv.MONGO_URI,
      JWT_ACCESS_SECRET: strongAccess,
      JWT_REFRESH_SECRET: strongRefresh,
      ACCESS_TOKEN_EXPIRES: '30m',
      REFRESH_TOKEN_EXPIRES: '14d',
    });
    assert.equal(viaAliases.jwtSecret, strongAccess);
    assert.equal(viaAliases.jwtExpiresIn, '30m');
    assert.equal(viaAliases.jwtRefreshExpiresIn, '14d');

    // Conflicting canonical vs alias secret must fail without leaking either value
    assert.throws(
      () =>
        validateAndBuildEnv({
          ...validProdEnv,
          JWT_ACCESS_SECRET: crypto.randomBytes(32).toString('hex'),
        }),
      (err) => /Conflicting environment variables/.test(err.message) && !err.message.includes(strongAccess)
    );

    // Production MONGO_URI checks & invalid duration checks
    assert.throws(
      () => validateAndBuildEnv({ ...validProdEnv, MONGO_URI: '' }),
      /Missing required environment variable: MONGO_URI/
    );
    assert.throws(
      () =>
        validateAndBuildEnv({
          ...validProdEnv,
          MONGO_URI: 'mongodb+srv://<db_user>:<db_password>@<cluster>.mongodb.net/swayysldb',
        }),
      /Invalid or placeholder environment variable: MONGO_URI/
    );
    assert.throws(
      () => validateAndBuildEnv({ ...validProdEnv, JWT_EXPIRES_IN: 'forever' }),
      /Invalid duration format for environment variable: JWT_EXPIRES_IN/
    );
  });
});
