import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as staffService from '../services/staff.service.js';

export const getStaff = asyncHandler(async (req, res) => {
  const data = await staffService.listStaffAndInvites(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, data, 'Seller team fetched'));
});

export const inviteStaff = asyncHandler(async (req, res) => {
  const data = await staffService.inviteStaffMember(
    req.sellerTenantId,
    req.user._id,
    req.body
  );
  res.status(201).json(new ApiResponse(201, data, 'Staff invitation sent'));
});

export const acceptInvite = asyncHandler(async (req, res) => {
  const data = await staffService.acceptStaffInvite(req.user, req.body.token);
  res.status(200).json(new ApiResponse(200, data, 'Invitation accepted! Team access activated.'));
});

export const updatePermissions = asyncHandler(async (req, res) => {
  const staff = await staffService.updateStaffPermissions(
    req.sellerTenantId,
    req.params.id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, { staff }, 'Staff permissions updated'));
});

export const removeStaff = asyncHandler(async (req, res) => {
  const data = await staffService.removeStaffMember(req.sellerTenantId, req.params.id);
  res.status(200).json(new ApiResponse(200, data, 'Staff member removed'));
});

export const getBusinessInventory = asyncHandler(async (req, res) => {
  const data = await staffService.getBusinessInventoryAndBranches(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, data, 'Business inventory fetched'));
});

export const exportBusinessReport = asyncHandler(async (req, res) => {
  const { buffer, contentType, extension } = await staffService.exportBusinessReport(
    req.sellerTenantId,
    req.query
  );
  res.setHeader('Content-Type', contentType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="swayysl-${req.query.type || 'sales'}-report.${extension}"`
  );
  res.send(buffer);
});
