import zlib from 'node:zlib';

const MIN_COMPRESS_BYTES = 1024;

/**
 * Lightweight zero-dependency gzip compression middleware for JSON API responses >= 1KB.
 * Binary streams (sendFile, spreadsheet exports, KYC attachments) remain completely untouched.
 */
export function gzipJsonCompression(req, res, next) {
  const acceptEncoding = String(req.headers['accept-encoding'] || '').toLowerCase();
  if (!acceptEncoding.includes('gzip')) return next();

  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.headersSent) return originalJson(body);

    const jsonString = JSON.stringify(body);
    if (!jsonString || Buffer.byteLength(jsonString, 'utf8') < MIN_COMPRESS_BYTES) {
      return originalJson(body);
    }

    try {
      const gz = zlib.gzipSync(jsonString, { level: zlib.constants.Z_BEST_SPEED });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.removeHeader('Content-Length');
      return res.send(gz);
    } catch {
      return originalJson(body);
    }
  };

  return next();
}
