import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as superAdminService from '../services/superAdmin.service.js';

export const getOverview = asyncHandler(async (_req, res) => {
  const data = await superAdminService.getPlatformOverview();
  res.status(200).json(new ApiResponse(200, data, 'Super Admin platform overview'));
});

export const getAdmins = asyncHandler(async (_req, res) => {
  const admins = await superAdminService.listAdmins();
  res.status(200).json(new ApiResponse(200, { admins }, 'Admins fetched'));
});

export const createAdmin = asyncHandler(async (req, res) => {
  const admin = await superAdminService.createAdminAccount(req.user, req.body);
  res.status(201).json(new ApiResponse(201, { admin }, 'Admin account created'));
});

export const updateAdminAccess = asyncHandler(async (req, res) => {
  const admin = await superAdminService.updateAdminAccess(
    req.user,
    req.params.adminId,
    req.body
  );
  res.status(200).json(new ApiResponse(200, { admin }, 'Admin access updated'));
});

export const getAuditLogs = asyncHandler(async (req, res) => {
  const result = await superAdminService.getAuditLogs(req.query);
  res.status(200).json(new ApiResponse(200, result, 'Audit logs fetched'));
});
