import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as leadService from '../services/lead.service.js';

// @desc    Get Paginated Buyer Leads List for Approved Seller CRM
// @route   GET /api/leads/seller
// @access  Private (Approved Seller / Leads Staff)
// Ye function lead controller ke 'get seller leads' operation se related hai — enquiry, offer ya order se aaye buyer leads filter aur search ke sath return karta hai.
export const getSellerLeads = asyncHandler(async (req, res) => {
  const data = await leadService.listSellerLeads(req.sellerTenantId, req.query);
  res.status(200).json(new ApiResponse(200, data, 'Buyer leads fetched'));
});

// @desc    Get Single Buyer Lead Details With Privacy Checks & Conversation Link
// @route   GET /api/leads/:id
// @access  Private (Approved Seller / Leads Staff)
// Ye function lead controller ke 'get lead by id' operation se related hai — ek specific buyer lead ke notes, status aur purchase/enquiry context fetch karta hai.
export const getLeadById = asyncHandler(async (req, res) => {
  const data = await leadService.getLeadDetail(req.sellerTenantId, req.params.id);
  res.status(200).json(new ApiResponse(200, data, 'Buyer lead detail fetched'));
});

// @desc    Update Buyer Lead Stage, Priority or Follow-up Reminder
// @route   PATCH /api/leads/:id
// @access  Private (Approved Seller / Leads Staff)
// Ye function lead controller ke 'update lead' operation se related hai — seller ko lead status (NEW/NEGOTIATING/CONVERTED) aur priority update karne deta hai.
export const updateLead = asyncHandler(async (req, res) => {
  const lead = await leadService.updateSellerLead(req.sellerTenantId, req.params.id, req.body);
  res.status(200).json(new ApiResponse(200, { lead }, 'Buyer lead updated'));
});

// @desc    Add Internal Seller Note to a Buyer Lead
// @route   POST /api/leads/:id/notes
// @access  Private (Approved Seller / Leads Staff)
// Ye function lead controller ke 'post lead note' operation se related hai — seller/staff ko followup notes aur buyer preferences lead par save karne deta hai.
export const postLeadNote = asyncHandler(async (req, res) => {
  const lead = await leadService.addLeadNote(
    req.sellerTenantId,
    req.user._id,
    req.params.id,
    req.body.text
  );
  res.status(201).json(new ApiResponse(201, { lead }, 'Lead note added'));
});

// @desc    Export Seller Buyer Leads as CSV or Excel (XLSX) File
// @route   GET /api/leads/seller/export
// @access  Private (Approved Seller / Leads Staff)
// Ye function lead controller ke 'export leads' operation se related hai — CRM leads list ka CSV ya Excel file export stream bhejta hai.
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
