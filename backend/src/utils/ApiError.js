// @desc    Operational HTTP error class carrying HTTP statusCode and structured validation details
// @layer   Utility Class
// @access  Internal
// Ye class application-wide HTTP errors (400/401/403/404/409) structured roop se throw karne ke liye use hoti hai.
export class ApiError extends Error {
  // @desc    Construct an ApiError instance with statusCode, message, optional field error list & stack trace
  // @layer   Constructor
  // @access  Internal
  // Ye constructor ApiError object ko statusCode, message aur field validation details ke saath initialize karta hai.
  constructor(statusCode, message, errors = [], data = undefined) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    if (data !== undefined) {
      this.data = data;
    }
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}
