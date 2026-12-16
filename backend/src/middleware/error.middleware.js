import { logger } from '../config/logger.js';
import { env } from '../config/env.js';

// @desc    Handle unmatched API/route paths with a clean JSON 404 payload
// @layer   Middleware
// @access  Public
// Ye middleware function error module ke 'notFoundHandler' operation se related hai — galat route path par 404 JSON error response return karta hai.
export function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    statusCode: 404,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

// @desc    Centralized Express error handler normalizing Mongo 11000, ValidationError, CastError & ApiError responses
// @layer   Middleware
// @access  Public
// Ye middleware function error module ke 'errorHandler' operation se related hai — duplicate key (409), Mongoose validation/cast errors aur unexpected 500 errors serialize karta hai.
export function errorHandler(err, req, res, _next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';
  let errors = err.errors || [];

  if (err.code === 11000) {
    statusCode = 409;
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    message = `An account with this ${field} already exists`;
  } else if (err.name === 'ValidationError') {
    statusCode = 400;
    message = 'Validation failed';
    errors = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }));
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path}`;
  }

  if (statusCode >= 500) {
    logger.error('Unhandled server error', {
      path: req.originalUrl,
      method: req.method,
      error: err.message,
    });
  }

  res.status(statusCode).json({
    success: false,
    statusCode,
    message,
    ...(errors.length ? { errors } : {}),
    ...(err.data !== undefined ? { data: err.data } : {}),
    ...(env.nodeEnv === 'development' && statusCode >= 500 ? { stack: err.stack } : {}),
  });
}
