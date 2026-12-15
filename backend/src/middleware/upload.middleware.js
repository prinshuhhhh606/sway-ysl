import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';
import {
  PRIVATE_UPLOAD_BUCKET,
  PUBLIC_UPLOAD_BUCKET,
  saveUploadToGridFS,
} from '../utils/mediaStorage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');
export const PRIVATE_UPLOADS_DIR = path.resolve(__dirname, '../../private_uploads');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
if (!fs.existsSync(PRIVATE_UPLOADS_DIR)) {
  fs.mkdirSync(PRIVATE_UPLOADS_DIR, { recursive: true });
}

const IMAGE_MIME_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const VIDEO_MIME_EXT = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
};

const AUDIO_MIME_EXT = {
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/wav': '.wav',
};

const DOC_MIME_EXT = {
  'application/pdf': '.pdf',
  ...IMAGE_MIME_EXT,
};

const SPREADSHEET_MIME_EXT = {
  'text/csv': '.csv',
  'application/csv': '.csv',
  'application/vnd.ms-excel': '.csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
};

// @desc    Validate actual binary magic byte headers against claimed MIME type to prevent spoofed file uploads
// @layer   Upload Security Helper
// @access  Internal
// Ye function upload middleware ke 'hasValidMagicBytes' operation se related hai — uploaded file ke binary signature bytes verify karke fake extension attacks rokta hai.
export function hasValidMagicBytes(buffer, mimeType) {
  if (!buffer || buffer.length < 4) return false;
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    return buffer.length >= 12 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'video/mp4' || mimeType === 'audio/mp4') {
    return buffer.length >= 8 && buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (mimeType === 'video/webm' || mimeType === 'audio/webm') {
    return (
      buffer[0] === 0x1a &&
      buffer[1] === 0x45 &&
      buffer[2] === 0xdf &&
      buffer[3] === 0xa3
    );
  }
  if (mimeType === 'audio/ogg') {
    return buffer.subarray(0, 4).toString('ascii') === 'OggS';
  }
  if (mimeType === 'audio/wav') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WAVE'
    );
  }
  if (mimeType === 'audio/mpeg') {
    return (
      buffer.subarray(0, 3).toString('ascii') === 'ID3' ||
      (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
    );
  }
  if (mimeType === 'application/pdf') {
    return buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }
  return false;
}

const memoryStorage = multer.memoryStorage();

// @desc    Multer middleware allowing up to 10 product gallery images (JPEG/PNG/WebP, 5MB each) in memory
// @layer   Upload Middleware
// @access  Private (Authenticated User)
// Ye middleware memory buffer mein ek saath max 10 validated images upload karne deta hai.
export const uploadImagesMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 10,
  },
  // @desc    Verify image MIME type whitelist for gallery uploads
  // @layer   Multer Filter
  // @access  Internal
  // Ye filter sirf JPEG, PNG aur WebP images allow karta hai.
  fileFilter: (_req, file, cb) => {
    if (!IMAGE_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only JPEG, PNG, and WebP images are permitted'));
    }
    return cb(null, true);
  },
}).array('images', 10);

// @desc    Multer middleware accepting a single avatar or chat image (max 5MB)
// @layer   Upload Middleware
// @access  Private (Authenticated User)
// Ye middleware avatar ya single chat photo upload validate aur parse karta hai.
export const uploadSingleImageMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
  // @desc    Verify single image MIME type against whitelist
  // @layer   Multer Filter
  // @access  Internal
  // Ye filter single image upload par safe MIME type check karta hai.
  fileFilter: (_req, file, cb) => {
    if (!IMAGE_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only JPEG, PNG, and WebP images are permitted'));
    }
    return cb(null, true);
  },
}).single('image');

// @desc    Multer middleware accepting a single listing showcase video (MP4/WebM up to 25MB)
// @layer   Upload Middleware
// @access  Private (Approved Seller)
// Ye middleware product video upload (max 25MB MP4/WebM) memory mein buffer karta hai.
export const uploadVideoMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 1,
  },
  // @desc    Verify allowed video MIME types (MP4/WebM)
  // @layer   Multer Filter
  // @access  Internal
  // Ye filter sirf MP4 aur WebM videos allow karta hai.
  fileFilter: (_req, file, cb) => {
    if (!VIDEO_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only MP4 and WebM videos are permitted'));
    }
    return cb(null, true);
  },
}).single('video');

// @desc    Multer middleware accepting a single voice note clip (WebM/OGG/MP3/M4A/WAV up to 6MB)
// @layer   Upload Middleware
// @access  Private (Authenticated User)
// Ye middleware chat voice-note audio clips (max 6MB) upload karne ke liye parse karta hai.
export const uploadVoiceMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 6 * 1024 * 1024,
    files: 1,
  },
  // @desc    Verify audio note MIME types
  // @layer   Multer Filter
  // @access  Internal
  // Ye filter supported audio voice formats verify karta hai.
  fileFilter: (_req, file, cb) => {
    if (!AUDIO_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only WebM, OGG, MP3, M4A, or WAV audio notes are permitted'));
    }
    return cb(null, true);
  },
}).single('voice');

// @desc    Multer middleware accepting a single chat or support attachment document (PDF/Image up to 8MB)
// @layer   Upload Middleware
// @access  Private (Authenticated User)
// Ye middleware support aur chat document attachments (max 8MB) accept karta hai.
export const uploadDocumentMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 1,
  },
  // @desc    Verify document MIME whitelist (PDF/Images)
  // @layer   Multer Filter
  // @access  Internal
  // Ye filter PDF ya image attachments allow karta hai.
  fileFilter: (_req, file, cb) => {
    if (!DOC_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only PDF, JPEG, PNG, and WebP documents are permitted'));
    }
    return cb(null, true);
  },
}).single('document');

// @desc    Multer middleware specifically capturing confidential KYC document upload field (`kycDocument`)
// @layer   Upload Middleware
// @access  Private (Seller)
// Ye middleware KYC verification document upload validate karke memory buffer karta hai.
export const uploadKycDocumentMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 1,
  },
  // @desc    Verify KYC identity/business document MIME type
  // @layer   Multer Filter
  // @access  Internal
  // Ye filter sirf valid PDF/Image KYC documents accept karta hai.
  fileFilter: (_req, file, cb) => {
    if (!DOC_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only PDF, JPEG, PNG, and WebP KYC documents are permitted'));
    }
    return cb(null, true);
  },
}).single('kycDocument');

// @desc    Multer parser supporting either `document` or `kycDocument` optional field on seller application
// @layer   Upload Middleware
// @access  Internal
// Ye parser Become a Seller form par multipart document optional fields handle karta hai.
const uploadApplicationFile = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 1,
  },
  // @desc    Verify seller application document MIME type
  // @layer   Multer Filter
  // @access  Internal
  // Ye filter Become a Seller upload par PDF/image verify karta hai.
  fileFilter: (_req, file, cb) => {
    if (!DOC_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only PDF, JPEG, PNG, and WebP identity documents are permitted'));
    }
    return cb(null, true);
  },
}).fields([
  { name: 'document', maxCount: 1 },
  { name: 'kycDocument', maxCount: 1 },
]);

// @desc    Conditionally parse multipart document on Become a Seller route or pass JSON body through unchanged
// @layer   Middleware
// @access  Private (Buyer)
// Ye middleware function upload module ke 'uploadOptionalApplicationDocumentMiddleware' operation se related hai — JSON payload par skip aur multipart par optional doc extract karta hai.
export function uploadOptionalApplicationDocumentMiddleware(req, res, next) {
  if (!req.is('multipart/form-data')) {
    return next();
  }
  return uploadApplicationFile(req, res, (err) => {
    if (err) return next(err);
    const files = req.files || {};
    req.file = files.document?.[0] || files.kycDocument?.[0] || undefined;
    return next();
  });
}

// @desc    Multer middleware parsing CSV/XLSX bulk catalog import spreadsheets (max 5MB)
// @layer   Upload Middleware
// @access  Private (Approved Seller)
// Ye middleware bulk listing import ke liye CSV ya XLSX file upload accept karta hai.
export const uploadSpreadsheetMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
  // @desc    Validate CSV/XLSX MIME type or file extension
  // @layer   Multer Filter
  // @access  Internal
  // Ye filter sirf `.csv` aur `.xlsx` spreadsheets allow karta hai.
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!SPREADSHEET_MIME_EXT[file.mimetype] && ext !== '.csv' && ext !== '.xlsx') {
      return cb(new ApiError(400, 'Only CSV or XLSX files are permitted for bulk import'));
    }
    return cb(null, true);
  },
}).single('file');

// @desc    Validate magic bytes and store public media onto local disk + MongoDB GridFS public bucket
// @layer   Storage Helper
// @access  Internal
// Ye function upload module ke 'persistValidatedUpload' operation se related hai — magic bytes verify karke file disk aur GridFS dono mein persist karta hai.
export async function persistValidatedUpload(file, folder = 'listings') {
  if (!file) return null;
  const ext =
    IMAGE_MIME_EXT[file.mimetype] ||
    VIDEO_MIME_EXT[file.mimetype] ||
    AUDIO_MIME_EXT[file.mimetype] ||
    DOC_MIME_EXT[file.mimetype];
  if (!ext || !hasValidMagicBytes(file.buffer, file.mimetype)) {
    throw new ApiError(400, 'Uploaded file failed content signature validation');
  }

  const targetDir = path.join(UPLOADS_DIR, folder);
  await fs.promises.mkdir(targetDir, { recursive: true });
  const filename = `${crypto.randomUUID()}${ext}`;
  const fullPath = path.join(targetDir, filename);
  await fs.promises.writeFile(fullPath, file.buffer);
  await saveUploadToGridFS(
    PUBLIC_UPLOAD_BUCKET,
    `${folder}/${filename}`,
    file.buffer,
    file.mimetype
  );

  return {
    filename,
    mimeType: file.mimetype,
    size: file.buffer.length,
    url: `/uploads/${folder}/${filename}`,
  };
}

// @desc    Validate KYC document signature and persist confidentially into private directory + private GridFS bucket
// @layer   Storage Helper
// @access  Internal
// Ye function upload module ke 'persistPrivateKycUpload' operation se related hai — KYC files ko public folder se door private_uploads aur GridFS mein store karta hai.
export async function persistPrivateKycUpload(file) {
  if (!file) return null;
  const ext = DOC_MIME_EXT[file.mimetype];
  if (!ext || !hasValidMagicBytes(file.buffer, file.mimetype)) {
    throw new ApiError(400, 'Uploaded KYC document failed signature validation');
  }

  const targetDir = path.join(PRIVATE_UPLOADS_DIR, 'kyc');
  await fs.promises.mkdir(targetDir, { recursive: true });
  const filename = `${crypto.randomUUID()}${ext}`;
  const fullPath = path.join(targetDir, filename);
  await fs.promises.writeFile(fullPath, file.buffer);
  const storagePath = path.join('kyc', filename);
  await saveUploadToGridFS(PRIVATE_UPLOAD_BUCKET, storagePath, file.buffer, file.mimetype);

  return {
    filename,
    mimeType: file.mimetype,
    storagePath,
  };
}

// @desc    Safely resolve a relative private upload path preventing directory traversal (`../`) attacks
// @layer   Storage Security Helper
// @access  Internal
// Ye function upload module ke 'resolvePrivateUploadPath' operation se related hai — path traversal rokkar sirf PRIVATE_UPLOADS_DIR ke andar file path resolve karta hai.
export function resolvePrivateUploadPath(relPath = '') {
  const clean = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const resolved = path.resolve(PRIVATE_UPLOADS_DIR, clean);
  if (
    resolved !== PRIVATE_UPLOADS_DIR &&
    !resolved.startsWith(`${PRIVATE_UPLOADS_DIR}${path.sep}`)
  ) {
    throw new ApiError(400, 'Invalid private file path');
  }
  return resolved;
}
