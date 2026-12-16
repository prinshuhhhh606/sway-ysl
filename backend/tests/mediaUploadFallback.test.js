import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import request from 'supertest';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_media_fallback_tests';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_for_media_fallback_tests';

const { default: app } = await import('../src/app.js');
const { User, USER_ROLES } = await import('../src/models/User.js');
const { Seller, SELLER_APPROVAL_STATUSES } = await import('../src/models/Seller.js');
const { SellerVerification } = await import('../src/models/SellerVerification.js');
const { PRIVATE_UPLOADS_DIR, UPLOADS_DIR, persistPrivateKycUpload } = await import(
  '../src/middleware/upload.middleware.js'
);
const { readRestrictedKycDocument } = await import('../src/services/sellerSecurity.service.js');

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27105;
let mongodProcess = null;
let tempDbPath = null;
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const filesToCleanup = [];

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
    tempDbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'swayysl-media-mongo-'));
    mongodProcess = await startLocalMongod(tempDbPath, TEST_PORT);
    uri = `mongodb://127.0.0.1:${TEST_PORT}/swayysl_media_test`;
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
  for (const absPath of filesToCleanup) {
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
  await Promise.all([
    User.deleteMany({}),
    Seller.deleteMany({}),
    SellerVerification.deleteMany({}),
  ]);
});

// Yeh test suite 'Upload Persistence & 404 Prevention' module behaviors verify karne se related hai
describe('Upload Persistence & 404 Prevention', () => {
  // Yeh test case 'serves GET /api/listings cleanly alongside GET /api/listings/public' functionality test karne se related hai
  it('serves GET /api/listings cleanly alongside GET /api/listings/public', async () => {
    const res1 = await request(app).get('/api/listings');
    const res2 = await request(app).get('/api/listings/public');
    assert.equal(res1.status, 200);
    assert.equal(res2.status, 200);
    assert.equal(res1.body.success, true);
  });

  // Yeh test case 'serves uploaded listing images from GridFS even after local uploads directory loses t' functionality test karne se related hai
  it('serves uploaded listing images from GridFS even after local uploads directory loses the file', async () => {
    const sellerReg = await request(app).post('/api/seller/register').send({
      name: 'Media Seller',
      email: 'mediaseller@example.com',
      phone: '9893099988',
      password: 'Password123',
      confirmPassword: 'Password123',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      acceptTerms: true,
    });
    assert.equal(sellerReg.status, 201);
    const sellerToken = sellerReg.body.data.accessToken;
    const sellerUserId = sellerReg.body.data.user.id;

    await Seller.updateOne(
      { userId: sellerUserId },
      {
        $set: {
          approvalStatus: SELLER_APPROVAL_STATUSES.APPROVED,
          isActive: true,
          isVerifiedSeller: true,
        },
      }
    );
    await Seller.db.model('User').updateOne(
      { _id: sellerUserId },
      {
        $set: {
          sellerStatus: 'APPROVED',
          activeRole: 'SELLER',
          activePanel: 'SELLER',
        },
      }
    );
    await request(app)
      .patch('/api/auth/active-role')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ activeRole: 'SELLER' });

    const uploadRes = await request(app)
      .post('/api/listings/upload-media')
      .set('Authorization', `Bearer ${sellerToken}`)
      .attach('images', TINY_PNG, { filename: 'sample.png', contentType: 'image/png' });
    assert.equal(uploadRes.status, 200);

    const uploadedUrl = uploadRes.body.data.files[0].url;
    const diskPath = path.join(UPLOADS_DIR, uploadedUrl.replace(/^\/uploads\//, ''));
    filesToCleanup.push(diskPath);

    // Delete file from ephemeral local disk to simulate Render restart / cross-env deploy
    assert.equal(fs.existsSync(diskPath), true);
    fs.unlinkSync(diskPath);
    assert.equal(fs.existsSync(diskPath), false);

    // Full GET should still return 200 OK with exact bytes from GridFS
    const fetchRes = await request(app).get(uploadedUrl);
    assert.equal(fetchRes.status, 200);
    assert.equal(fetchRes.headers['content-type'], 'image/png');
    assert.equal(Buffer.compare(fetchRes.body, TINY_PNG), 0);

    // Allow any background atomic cache warm to settle, then remove disk file to force GridFS path
    await new Promise((r) => setTimeout(r, 80));
    if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
    const headRes = await request(app).head(uploadedUrl);
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers['content-length'], String(TINY_PNG.length));

    const rangeRes = await request(app).get(uploadedUrl).set('Range', 'bytes=0-7');
    assert.equal(rangeRes.status, 206);
    assert.equal(Buffer.compare(rangeRes.body, TINY_PNG.subarray(0, 8)), 0);

    // Unknown file must still return 404
    const missingRes = await request(app).get('/uploads/listings/does-not-exist-anywhere.png');
    assert.equal(missingRes.status, 404);
  });

  // Yeh test case 'retrieves private KYC uploads from GridFS when local file is absent' functionality test karne se related hai
  it('retrieves private KYC uploads from GridFS when local file is absent', async () => {
    const user = await User.create({
      name: 'KYC Seller',
      email: 'kycseller@example.com',
      password: 'Password123',
      roles: [USER_ROLES.BUYER, USER_ROLES.SELLER],
      isActive: true,
    });
    const seller = await Seller.create({
      userId: user._id,
      displayName: 'KYC Seller',
      phone: '9893077711',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
    });

    const saved = await persistPrivateKycUpload({
      mimetype: 'image/png',
      buffer: TINY_PNG,
    });
    const absPath = path.join(PRIVATE_UPLOADS_DIR, saved.storagePath);
    filesToCleanup.push(absPath);

    await SellerVerification.create({
      userId: user._id,
      sellerId: seller._id,
      kycDocumentPath: saved.storagePath,
      kycDocumentMimeType: saved.mimeType,
    });

    fs.unlinkSync(absPath);
    assert.equal(fs.existsSync(absPath), false);

    const doc = await readRestrictedKycDocument(user, user._id.toString());
    assert.equal(doc.mimeType, 'image/png');
    assert.equal(Buffer.compare(doc.buffer, TINY_PNG), 0);
    assert.ok(backendRoot);
  });
});
