import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as staffService from '../services/staff.service.js';

// @desc    List Active Seller Staff Members, Invitations & Role Permissions Map
// @route   GET /api/seller/staff
// @access  Private (Approved Seller / Team Staff)
// Ye function staff controller ke 'get staff' operation se related hai — seller tenant ke team members aur pending email invitations return karta hai.
export const getStaff = asyncHandler(async (req, res) => {
  const data = await staffService.listStaffAndInvites(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, data, 'Seller team fetched'));
});

// @desc    Invite a Staff Member to Seller Store With Role & Granular Permissions
// @route   POST /api/seller/staff/invite
// @access  Private (Approved Seller Owner / Team Admin)
// Ye function staff controller ke 'invite staff' operation se related hai — email invite token aur assigned permissions store ke liye banata hai.
export const inviteStaff = asyncHandler(async (req, res) => {
  const data = await staffService.inviteStaffMember(
    req.sellerTenantId,
    req.user._id,
    req.body
  );
  res.status(201).json(new ApiResponse(201, data, 'Staff invitation sent'));
});

// @desc    Accept Pending Seller Staff Invitation Token as Authenticated User
// @route   POST /api/seller/staff/accept-invite
// @access  Private (Authenticated User)
// Ye function staff controller ke 'accept invite' operation se related hai — invite token verify karke user ko seller store staff membership assign karta hai.
export const acceptInvite = asyncHandler(async (req, res) => {
  const data = await staffService.acceptStaffInvite(req.user, req.body.token);
  res.status(200).json(new ApiResponse(200, data, 'Invitation accepted! Team access activated.'));
});

// @desc    Update Staff Role, Permissions Array or Active Status
// @route   PATCH /api/seller/staff/:id/permissions
// @access  Private (Approved Seller Owner / Team Admin)
// Ye function staff controller ke 'update permissions' operation se related hai — team member ke assigned permissions aur branch access update karta hai.
export const updatePermissions = asyncHandler(async (req, res) => {
  const staff = await staffService.updateStaffPermissions(
    req.sellerTenantId,
    req.params.id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, { staff }, 'Staff permissions updated'));
});

// @desc    Remove / Revoke Staff Access From Seller Tenant Store
// @route   DELETE /api/seller/staff/:id
// @access  Private (Approved Seller Owner / Team Admin)
// Ye function staff controller ke 'remove staff' operation se related hai — staff member ko store team se remove ya deactivate karta hai.
export const removeStaff = asyncHandler(async (req, res) => {
  const data = await staffService.removeStaffMember(req.sellerTenantId, req.params.id);
  res.status(200).json(new ApiResponse(200, data, 'Staff member removed'));
});

// @desc    Get Multi-Branch Business Inventory & Low-Stock Threshold Alerts
// @route   GET /api/seller/staff/business/inventory
// @access  Private (Approved Seller / Inventory Staff)
// Ye function staff controller ke 'get business inventory' operation se related hai — sabhi store branches ke product stock aur low-stock items list karta hai.
export const getBusinessInventory = asyncHandler(async (req, res) => {
  const data = await staffService.getBusinessInventoryAndBranches(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, data, 'Business inventory fetched'));
});

// @desc    Export Sales, Tax, Inventory or Accounting Spreadsheet Report
// @route   GET /api/seller/staff/business/export
// @access  Private (Approved Seller / Staff)
// Ye function staff controller ke 'export business report' operation se related hai — requested report type ka CSV ya XLSX file stream generate karke bhejta hai.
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
