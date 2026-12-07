import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';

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
    return buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF';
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

export const uploadImagesMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 10,
  },
  fileFilter: (_req, file, cb) => {
    if (!IMAGE_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only JPEG, PNG, and WebP images are permitted'));
    }
    return cb(null, true);
  },
}).array('images', 10);

export const uploadSingleImageMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!IMAGE_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only JPEG, PNG, and WebP images are permitted'));
    }
    return cb(null, true);
  },
}).single('image');

export const uploadVideoMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!VIDEO_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only MP4 and WebM videos are permitted'));
    }
    return cb(null, true);
  },
}).single('video');

export const uploadVoiceMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 6 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!AUDIO_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only WebM, OGG, MP3, M4A, or WAV audio notes are permitted'));
    }
    return cb(null, true);
  },
}).single('voice');

export const uploadDocumentMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!DOC_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only PDF, JPEG, PNG, and WebP documents are permitted'));
    }
    return cb(null, true);
  },
}).single('document');

export const uploadKycDocumentMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!DOC_MIME_EXT[file.mimetype]) {
      return cb(new ApiError(400, 'Only PDF, JPEG, PNG, and WebP KYC documents are permitted'));
    }
    return cb(null, true);
  },
}).single('kycDocument');

export const uploadSpreadsheetMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!SPREADSHEET_MIME_EXT[file.mimetype] && ext !== '.csv' && ext !== '.xlsx') {
      return cb(new ApiError(400, 'Only CSV or XLSX files are permitted for bulk import'));
    }
    return cb(null, true);
  },
}).single('file');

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

  return {
    filename,
    mimeType: file.mimetype,
    size: file.buffer.length,
    url: `/uploads/${folder}/${filename}`,
  };
}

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

  return {
    filename,
    mimeType: file.mimetype,
    storagePath: path.join('kyc', filename),
  };
}

export function resolvePrivateUploadPath(relPath = '') {
  const clean = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const resolved = path.resolve(PRIVATE_UPLOADS_DIR, clean);
  if (!resolved.startsWith(PRIVATE_UPLOADS_DIR)) {
    throw new ApiError(400, 'Invalid private file path');
  }
  return resolved;
}
