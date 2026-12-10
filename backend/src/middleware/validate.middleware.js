import { ApiError } from '../utils/ApiError.js';
import { sanitizeObject } from '../utils/sanitize.js';

// @desc    Sanitize and validate request body, query & params against a Zod schema before controller execution
// @layer   Middleware Factory
// @access  Internal
// Ye middleware factory validate module ke 'validate' operation se related hai — NoSQL sanitize karke Zod schema validate karta hai aur invalid input par 400 ApiError deta hai.
export const validate = (schema) => (req, _res, next) => {
  req.body = sanitizeObject(req.body);
  req.query = sanitizeObject(req.query);
  req.params = sanitizeObject(req.params);

  const result = schema.safeParse({
    body: req.body,
    query: req.query,
    params: req.params,
  });

  if (!result.success) {
    const errors = result.error.issues.map((issue) => ({
      field: issue.path.slice(1).join('.') || 'request',
      message: issue.message,
    }));
    return next(new ApiError(400, errors[0]?.message || 'Validation failed', errors));
  }

  if (result.data.body !== undefined) req.body = result.data.body;
  return next();
};
