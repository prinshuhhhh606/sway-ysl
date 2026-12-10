// @desc    Wrap async Express route handlers and automatically forward thrown/rejected errors to errorHandler
// @layer   Utility Wrapper
// @access  Internal
// Ye helper async controller functions se try/catch boilerplate hatakar errors ko Express next(err) par forward karta hai.
export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};
