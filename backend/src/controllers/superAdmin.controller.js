import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as superAdminService from '../services/superAdmin.service.js';

// @desc    Get Global Platform Health, User, Admin & Listing Summary Counts
// @route   GET /api/super-admin/overview
// @access  Private (Super Admin Only)
// Ye function super admin controller ke 'get overview' operation se related hai — DB connectivity, platform stats, uptime aur audit logs ki sankhya return karta hai.
export const getOverview = asyncHandler(async (_req, res) => {
  const data = await superAdminService.getPlatformOverview();
  res.status(200).json(new ApiResponse(200, data, 'Super Admin platform overview'));
});

// @desc    List All Marketplace Admin Accounts With Role Titles & Permissions
// @route   GET /api/super-admin/admins
// @access  Private (Super Admin Only)
// Ye function super admin controller ke 'get admins' operation se related hai — platform ke saare admins aur unke assigned RBAC permissions array return karta hai.
export const getAdmins = asyncHandler(async (_req, res) => {
  const admins = await superAdminService.listAdmins();
  res.status(200).json(new ApiResponse(200, { admins }, 'Admins fetched'));
});

// @desc    Create a New Granular Permission-Scoped Admin Account
// @route   POST /api/super-admin/admins
// @access  Private (Super Admin Only)
// Ye function super admin controller ke 'create admin' operation se related hai — naya ADMIN User aur AdminRole document banata hai aur audit trail log karta hai.
export const createAdmin = asyncHandler(async (req, res) => {
  const admin = await superAdminService.createAdminAccount(req.user, req.body);
  res.status(201).json(new ApiResponse(201, { admin }, 'Admin account created'));
});

// @desc    Update Existing Admin Account Role Title, Permissions or Suspend Status
// @route   PATCH /api/super-admin/admins/:adminId/access
// @access  Private (Super Admin Only)
// Ye function super admin controller ke 'update admin access' operation se related hai — admin ke permissions badalta hai aur suspend karne par uske sockets disconnect karta hai.
export const updateAdminAccess = asyncHandler(async (req, res) => {
  const admin = await superAdminService.updateAdminAccess(
    req.user,
    req.params.adminId,
    req.body
  );
  res.status(200).json(new ApiResponse(200, { admin }, 'Admin access updated'));
});

// @desc    Get Paginated Platform Immutable Audit Trail Logs
// @route   GET /api/super-admin/audit-logs
// @access  Private (Super Admin Only)
// Ye function super admin controller ke 'get audit logs' operation se related hai — admin/super-admin ke saare sensitive actions filter aur pagination ke sath return karta hai.
export const getAuditLogs = asyncHandler(async (req, res) => {
  const result = await superAdminService.getAuditLogs(req.query);
  res.status(200).json(new ApiResponse(200, result, 'Audit logs fetched'));
});
