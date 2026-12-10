/**
 * Recursively strip MongoDB operator keys ($...) and prototype pollution keys
 * from request payloads to prevent NoSQL injection.
 */
// @desc    Recursively sanitize objects/arrays to remove Mongo `$` operator keys, dotted paths & prototype keys
// @layer   Security Utility
// @access  Internal
// Ye utility function sanitize module ke 'sanitizeObject' operation se related hai — NoSQL operator injection aur __proto__/constructor pollution attacks rokta hai.
export function sanitizeObject(input) {
  if (input === null || typeof input !== 'object') {
    return input;
  }

  if (Array.isArray(input)) {
    return input.map(sanitizeObject);
  }

  const clean = {};
  for (const [key, value] of Object.entries(input)) {
    if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor') {
      continue;
    }
    clean[key] = sanitizeObject(value);
  }
  return clean;
}
