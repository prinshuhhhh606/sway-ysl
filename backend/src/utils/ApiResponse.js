// @desc    Standardized JSON success response envelope returned by all SWAYYSL controllers
// @layer   Utility Class
// @access  Internal
// Ye class consistent API responses (`success`, `statusCode`, `message`, `data`) format karne ke liye use hoti hai.
export class ApiResponse {
  // @desc    Initialize ApiResponse payload marking success=true when statusCode < 400
  // @layer   Constructor
  // @access  Internal
  // Ye constructor uniform status code, message aur data payload ke saath API response object banata hai.
  constructor(statusCode, data = null, message = 'Success') {
    this.success = statusCode < 400;
    this.statusCode = statusCode;
    this.message = message;
    this.data = data;
  }
}
