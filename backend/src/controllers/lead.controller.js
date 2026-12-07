import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as leadService from '../services/lead.service.js';

export const getSellerLeads = asyncHandler(async (req, res) => {
  const data = await leadService.listSellerLeads(req.sellerTenantId, req.query);
  res.status(200).json(new ApiResponse(200, data, 'Buyer leads fetched'));
});

export const getLeadById = asyncHandler(async (req, res) => {
  const data = await leadService.getLeadDetail(req.sellerTenantId, req.params.id);
  res.status(200).json(new ApiResponse(200, data, 'Buyer lead detail fetched'));
});

export const updateLead = asyncHandler(async (req, res) => {
  const lead = await leadService.updateSellerLead(req.sellerTenantId, req.params.id, req.body);
  res.status(200).json(new ApiResponse(200, { lead }, 'Buyer lead updated'));
});

export const postLeadNote = asyncHandler(async (req, res) => {
  const lead = await leadService.addLeadNote(
    req.sellerTenantId,
    req.user._id,
    req.params.id,
    req.body.text
  );
  res.status(201).json(new ApiResponse(201, { lead }, 'Lead note added'));
});

export const exportLeads = asyncHandler(async (req, res) => {
  const { buffer, contentType, extension } = await leadService.exportSellerLeads(
    req.sellerTenantId,
    req.query
  );
  res.setHeader('Content-Type', contentType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="swayysl-buyer-leads.${extension}"`
  );
  res.send(buffer);
});
