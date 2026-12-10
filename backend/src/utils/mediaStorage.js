import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';

export const PUBLIC_UPLOAD_BUCKET = 'public_uploads';
export const PRIVATE_UPLOAD_BUCKET = 'private_uploads';

const EXT_CONTENT_TYPES = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
};

// @desc    Map file extension to HTTP MIME content-type with safe binary fallback
// @layer   Media Storage Helper
// @access  Internal
// Ye helper mediaStorage module ke 'inferContentType' operation se related hai — filename extension ke hisaab se valid MIME content-type detect karta hai.
export function inferContentType(filename = '', fallback = 'application/octet-stream') {
  const ext = path.extname(filename).toLowerCase();
  return EXT_CONTENT_TYPES[ext] || fallback;
}

// @desc    Normalize slashes and strip leading path slashes from relative media keys
// @layer   Media Storage Helper
// @access  Internal
// Ye helper Windows backslashes ko clean POSIX path mein normalize karta hai.
export function normalizeStorageKey(rawKey = '') {
  return String(rawKey || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/');
}

// @desc    Validate normalized media key against path traversal, null bytes, and safe character pattern
// @layer   Media Storage Security Helper
// @access  Internal
// Ye security helper verify karta hai ki storage key mein `..` traversal ya illegal characters na hon.
export function isValidStorageKey(key = '') {
  if (!key || key.includes('..') || key.includes('\0')) return false;
  return /^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9._-]+)+$/.test(key);
}

// @desc    Instantiate MongoDB GridFSBucket when Mongoose connection is active
// @layer   Media Storage Helper
// @access  Internal
// Ye internal helper active MongoDB connection check karke GridFSBucket instance banata hai.
function getBucket(bucketName) {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return null;
  }
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName });
}

// @desc    Store uploaded file buffer into MongoDB GridFS bucket idempotently (ephemeral-disk fallback for Render)
// @layer   Media Storage Utility
// @access  Internal
// Ye function mediaStorage module ke 'saveUploadToGridFS' operation se related hai — uploaded file ko MongoDB GridFS mein backup store karta hai taaki container restart par images na lost hon.
export async function saveUploadToGridFS(bucketName, rawKey, buffer, contentType) {
  const bucket = getBucket(bucketName);
  const key = normalizeStorageKey(rawKey);
  if (!bucket || !isValidStorageKey(key) || !Buffer.isBuffer(buffer)) {
    return false;
  }

  const existing = await bucket.find({ filename: key }).limit(1).toArray();
  if (existing.length > 0) {
    return true;
  }

  await new Promise((resolve, reject) => {
    const uploadStream = bucket.openUploadStream(key, {
      contentType: contentType || inferContentType(key),
      metadata: {
        key,
        contentType: contentType || inferContentType(key),
      },
    });
    uploadStream.on('error', reject);
    uploadStream.on('finish', resolve);
    uploadStream.end(buffer);
  });

  return true;
}

// @desc    Look up a GridFS stored file metadata entry by storage key
// @layer   Media Storage Utility
// @access  Internal
// Ye helper GridFS bucket mein file existence aur metadata lookup karta hai.
export async function findUploadInGridFS(bucketName, rawKey) {
  const bucket = getBucket(bucketName);
  const key = normalizeStorageKey(rawKey);
  if (!bucket || !isValidStorageKey(key)) {
    return null;
  }
  const files = await bucket.find({ filename: key }).limit(1).toArray();
  if (!files.length) return null;
  return { bucket, file: files[0], key };
}

// @desc    Download complete file Buffer and MIME metadata from GridFS (used for private KYC streaming)
// @layer   Media Storage Utility
// @access  Internal
// Ye function mediaStorage module ke 'readUploadBufferFromGridFS' operation se related hai — GridFS se full file buffer download karke stream ya buffer ke roop mein deta hai.
export async function readUploadBufferFromGridFS(bucketName, rawKey) {
  const found = await findUploadInGridFS(bucketName, rawKey);
  if (!found) return null;

  const { bucket, file } = found;
  const chunks = [];
  await new Promise((resolve, reject) => {
    const stream = bucket.openDownloadStream(file._id);
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });

  return {
    buffer: Buffer.concat(chunks),
    mimeType: file.contentType || file.metadata?.contentType || inferContentType(found.key),
  };
}

// @desc    Parse HTTP Range header for video/audio byte-range streaming (206 Partial Content)
// @layer   Media Storage Helper
// @access  Internal
// Ye helper HTML5 video/audio scrubbing ke liye HTTP `Range: bytes=...` header parse karta hai.
function parseByteRange(rangeHeader, totalLength) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=') || totalLength <= 0) {
    return null;
  }
  const [rawStart, rawEnd] = rangeHeader.replace(/^bytes=/, '').split('-');
  const start = rawStart === '' ? Math.max(0, totalLength - Number(rawEnd)) : Number(rawStart);
  const end = rawStart === '' ? totalLength - 1 : rawEnd === '' ? totalLength - 1 : Number(rawEnd);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || end >= totalLength) {
    return 'INVALID';
  }
  return { start, end };
}

// @desc    Express middleware serving GridFS uploads with byte-range streaming and automatic local disk warming
// @layer   Media Storage Middleware
// @access  Public
// Ye middleware function mediaStorage module ke 'createGridFsUploadMiddleware' operation se related hai — GridFS se media stream karta hai aur local cache warm karta hai.
export function createGridFsUploadMiddleware(localUploadsDir) {
  // @desc    Handle GET/HEAD /uploads requests falling back to MongoDB GridFS
  // @layer   Express Middleware Handler
  // @access  Public
  // Ye handler 206 Partial Content streaming aur atomic local disk caching support karta hai.
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return next();
    }

    const key = normalizeStorageKey(req.path);
    if (!isValidStorageKey(key)) {
      return next();
    }

    try {
      const found = await findUploadInGridFS(PUBLIC_UPLOAD_BUCKET, key);
      if (!found) {
        return next();
      }

      const { bucket, file } = found;
      const contentType = file.contentType || file.metadata?.contentType || inferContentType(key);
      const totalSize = Number(file.length || 0);

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=604800');
      res.setHeader('Accept-Ranges', 'bytes');

      const range = parseByteRange(req.headers.range, totalSize);
      if (range === 'INVALID') {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        return res.status(416).end();
      }

      if (range) {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${totalSize}`);
        res.setHeader('Content-Length', String(range.end - range.start + 1));
        if (req.method === 'HEAD') return res.end();

        const partialStream = bucket.openDownloadStream(file._id, {
          start: range.start,
          end: range.end + 1,
        });
        partialStream.on('error', next);
        return partialStream.pipe(res);
      }

      res.status(200);
      res.setHeader('Content-Length', String(totalSize));
      if (req.method === 'HEAD') {
        return res.end();
      }

      // Stream from GridFS and warm local disk cache in a single pass for files <= 8MB
      const stream = bucket.openDownloadStream(file._id);
      const shouldCacheLocal = Boolean(localUploadsDir) && totalSize <= 8 * 1024 * 1024;
      const localDest = shouldCacheLocal ? path.resolve(localUploadsDir, key) : '';
      const canWriteCache =
        shouldCacheLocal && localDest.startsWith(localUploadsDir) && !fs.existsSync(localDest);
      const cacheChunks = canWriteCache ? [] : null;

      if (cacheChunks) {
        stream.on('data', (chunk) => cacheChunks.push(chunk));
        stream.on('end', () => {
          const tmpDest = `${localDest}.${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`;
          // @desc    Write downloaded GridFS chunks atomically to local cache via temp file rename
          // @layer   Cache Warming Hook
          // @access  Internal
          // Ye promise file ko atomic rename ke saath local disk par cache karta hai taaki next requests direct disk se serve hon.
          fs.promises
            .mkdir(path.dirname(localDest), { recursive: true })
            .then(() => fs.promises.writeFile(tmpDest, Buffer.concat(cacheChunks)))
            .then(() => fs.promises.rename(tmpDest, localDest))
            .catch(() => {
              // @desc    Clean up orphan temporary cache file if atomic rename fails
              // @layer   Cache Cleanup Hook
              // @access  Internal
              // Ye cleanup partial temp file ko safely delete karta hai.
              fs.promises.unlink(tmpDest).catch(() => {});
            });
        });
      }

      stream.on('error', next);
      return stream.pipe(res);
    } catch (err) {
      return next(err);
    }
  };
}

// @desc    Recursively traverse a local upload directory returning all file paths
// @layer   Media Storage Helper
// @access  Internal
// Ye recursive helper directory tree se saari local uploaded files scan karta hai.
async function walkFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(full)));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

// @desc    Sync existing local disk uploads into GridFS bucket during server boot
// @layer   Media Storage Utility
// @access  Internal
// Ye function mediaStorage module ke 'syncLocalDirectoryToGridFS' operation se related hai — startup par local upload files ko GridFS bucket mein mirror karta hai.
export async function syncLocalDirectoryToGridFS(baseDir, bucketName) {
  if (!getBucket(bucketName)) return 0;
  const files = await walkFiles(baseDir);
  let synced = 0;
  for (const fullPath of files) {
    const relKey = normalizeStorageKey(path.relative(baseDir, fullPath));
    if (!isValidStorageKey(relKey)) continue;
    const buffer = await fs.promises.readFile(fullPath);
    const saved = await saveUploadToGridFS(bucketName, relKey, buffer, inferContentType(relKey));
    if (saved) synced += 1;
  }
  return synced;
}
