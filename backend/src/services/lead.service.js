import { BuyerLead, LEAD_PRIORITIES, LEAD_STATUSES } from '../models/BuyerLead.js';
import { Order } from '../models/Order.js';
import { Offer } from '../models/Offer.js';
import { Message } from '../models/Message.js';
import { ApiError } from '../utils/ApiError.js';
import { buildExportSpreadsheet } from '../utils/spreadsheet.js';

// @desc    Create or update a CRM buyer lead entry whenever buyer sends enquiry, offer, or contact request
// @layer   Service
// @access  Internal
// Ye function lead service ke 'upsertBuyerLead' operation se related hai — buyer-listing pair ka CRM lead track karke repeat-buyer priority automatically assign karta hai.
export async function upsertBuyerLead({
  sellerId,
  buyerId,
  listingId = null,
  conversationId = null,
  source = 'ENQUIRY',
  priority,
  status,
  contactConsentGranted,
  buyerContactPreview = '',
}) {
  if (!sellerId || !buyerId || sellerId.toString() === buyerId.toString()) {
    return null;
  }

  const [priorLeadsCount, priorOrdersCount] = await Promise.all([
    BuyerLead.countDocuments({ sellerId, buyerId }),
    Order.countDocuments({ sellerId, buyerId }),
  ]);
  const isRepeatBuyer = priorLeadsCount > 0 || priorOrdersCount > 0;

  let lead = await BuyerLead.findOne({ sellerId, buyerId, listingId });
  if (!lead) {
    lead = await BuyerLead.create({
      sellerId,
      buyerId,
      listingId,
      conversationId,
      source,
      status: status || LEAD_STATUSES.NEW,
      priority: priority || (isRepeatBuyer ? LEAD_PRIORITIES.HIGH : LEAD_PRIORITIES.MEDIUM),
      contactConsentGranted: Boolean(contactConsentGranted),
      buyerContactPreview,
      lastContactAt: new Date(),
      enquiryCount: 1,
      isRepeatBuyer,
    });
    return lead;
  }

  lead.lastContactAt = new Date();
  lead.enquiryCount = (lead.enquiryCount || 0) + 1;
  if (conversationId) lead.conversationId = conversationId;
  if (isRepeatBuyer) lead.isRepeatBuyer = true;
  if (priority) lead.priority = priority;
  if (status) {
    lead.status = status;
  } else if (source === 'OFFER' && lead.status === LEAD_STATUSES.NEW) {
    lead.status = LEAD_STATUSES.NEGOTIATING;
  }
  if (contactConsentGranted !== undefined) {
    lead.contactConsentGranted = Boolean(contactConsentGranted);
  }
  if (buyerContactPreview) {
    lead.buyerContactPreview = buyerContactPreview;
  }
  await lead.save();
  return lead;
}

// @desc    Increment seller response counter and move NEW lead to CONTACTED stage on seller reply
// @layer   Service
// @access  Internal
// Ye function lead service ke 'recordLeadSellerResponse' operation se related hai — seller reply bhejte hi lead stage CONTACTED update karta hai.
export async function recordLeadSellerResponse({ sellerId, buyerId, listingId = null }) {
  if (!sellerId || !buyerId) return;
  const lead = await BuyerLead.findOne({ sellerId, buyerId, listingId });
  if (!lead) return;
  lead.responseCount = (lead.responseCount || 0) + 1;
  lead.lastContactAt = new Date();
  if (lead.status === LEAD_STATUSES.NEW) {
    lead.status = LEAD_STATUSES.CONTACTED;
  }
  await lead.save();
}

// @desc    List paginated seller CRM leads with stage counts while masking buyer contact info without consent
// @layer   Service
// @access  Private (Approved Seller / MANAGE_LEADS Staff)
// Ye function lead service ke 'listSellerLeads' operation se related hai — seller ke CRM buyer leads filter/search karta hai aur bina consent buyer phone/email hide rakhta hai.
export async function listSellerLeads(sellerTenantId, query = {}) {
  const { status, priority, source, repeatOnly, q, page = 1, limit = 30 } = query;
  const filter = { sellerId: sellerTenantId };

  if (status && status !== 'ALL' && Object.values(LEAD_STATUSES).includes(status)) {
    filter.status = status;
  }
  if (priority && priority !== 'ALL' && Object.values(LEAD_PRIORITIES).includes(priority)) {
    filter.priority = priority;
  }
  if (source && source !== 'ALL') {
    filter.source = source;
  }
  if (repeatOnly === 'true') {
    filter.isRepeatBuyer = true;
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 30));

  const leads = await BuyerLead.find(filter)
    .sort({ lastContactAt: -1 })
    .populate('buyerId', 'name profileImage location.city email phone')
    .populate('listingId', 'title price images status location.city')
    .populate('conversationId', 'lastMessageText lastMessageAt unreadBySeller');

  const safeLeads = leads.map((leadDoc) => {
    const obj = leadDoc.toObject();
    // Privacy protection: only expose buyer private email/phone if contactConsentGranted === true
    if (obj.buyerId) {
      if (!obj.contactConsentGranted) {
        delete obj.buyerId.email;
        delete obj.buyerId.phone;
      }
    }
    return obj;
  });

  const filtered =
    q && q.trim()
      ? safeLeads.filter((l) => {
          const term = q.trim().toLowerCase();
          return (
            (l.buyerId?.name || '').toLowerCase().includes(term) ||
            (l.listingId?.title || '').toLowerCase().includes(term) ||
            (l.buyerId?.location?.city || '').toLowerCase().includes(term)
          );
        })
      : safeLeads;

  const total = filtered.length;
  const start = (pageNum - 1) * limitNum;
  const paginated = filtered.slice(start, start + limitNum);

  const counts = {
    ALL: safeLeads.length,
    NEW: safeLeads.filter((l) => l.status === LEAD_STATUSES.NEW).length,
    CONTACTED: safeLeads.filter((l) => l.status === LEAD_STATUSES.CONTACTED).length,
    NEGOTIATING: safeLeads.filter((l) => l.status === LEAD_STATUSES.NEGOTIATING).length,
    CONVERTED: safeLeads.filter((l) => l.status === LEAD_STATUSES.CONVERTED).length,
    LOST: safeLeads.filter((l) => l.status === LEAD_STATUSES.LOST).length,
    REPEAT_BUYERS: safeLeads.filter((l) => l.isRepeatBuyer).length,
  };

  return {
    leads: paginated,
    counts,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      pages: Math.ceil(total / limitNum) || 1,
    },
  };
}

// @desc    Fetch single lead profile along with recent negotiation offers and chat messages
// @layer   Service
// @access  Private (Approved Seller / MANAGE_LEADS Staff)
// Ye function lead service ke 'getLeadDetail' operation se related hai — ek specific buyer lead ke recent messages, offers aur seller notes laata hai.
export async function getLeadDetail(sellerTenantId, leadId) {
  const lead = await BuyerLead.findOne({ _id: leadId, sellerId: sellerTenantId })
    .populate('buyerId', 'name profileImage location.city email phone')
    .populate('listingId', 'title price images status category location.city')
    .populate('notes.authorId', 'name');

  if (!lead) throw new ApiError(404, 'Buyer lead not found');

  const obj = lead.toObject();
  if (obj.buyerId && !obj.contactConsentGranted) {
    delete obj.buyerId.email;
    delete obj.buyerId.phone;
  }

  const [offers, messages] = await Promise.all([
    Offer.find({
      sellerId: sellerTenantId,
      buyerId: lead.buyerId?._id,
      ...(lead.listingId ? { listingId: lead.listingId._id } : {}),
    })
      .sort({ createdAt: -1 })
      .limit(10),
    lead.conversationId
      ? Message.find({ conversationId: lead.conversationId })
          .sort({ createdAt: -1 })
          .limit(20)
      : Promise.resolve([]),
  ]);

  return {
    lead: obj,
    offers,
    recentMessages: messages.reverse(),
  };
}

// @desc    Update buyer lead CRM stage, priority level, or scheduled follow-up reminder
// @layer   Service
// @access  Private (Approved Seller / MANAGE_LEADS Staff)
// Ye function lead service ke 'updateSellerLead' operation se related hai — lead pipeline status, priority aur followUpAt update karta hai.
export async function updateSellerLead(sellerTenantId, leadId, payload) {
  const lead = await BuyerLead.findOne({ _id: leadId, sellerId: sellerTenantId });
  if (!lead) throw new ApiError(404, 'Buyer lead not found');

  if (payload.status && Object.values(LEAD_STATUSES).includes(payload.status)) {
    lead.status = payload.status;
  }
  if (payload.priority && Object.values(LEAD_PRIORITIES).includes(payload.priority)) {
    lead.priority = payload.priority;
  }
  if (payload.followUpAt !== undefined) {
    lead.followUpAt = payload.followUpAt ? new Date(payload.followUpAt) : null;
  }
  await lead.save();
  return lead;
}

// @desc    Append an internal seller CRM follow-up note onto a buyer lead record
// @layer   Service
// @access  Private (Approved Seller / MANAGE_LEADS Staff)
// Ye function lead service ke 'addLeadNote' operation se related hai — buyer lead par timestamped internal note add karta hai.
export async function addLeadNote(sellerTenantId, actorId, leadId, text) {
  if (!text || !text.trim()) {
    throw new ApiError(400, 'Note text is required');
  }
  const lead = await BuyerLead.findOne({ _id: leadId, sellerId: sellerTenantId });
  if (!lead) throw new ApiError(404, 'Buyer lead not found');

  lead.notes.push({
    text: text.trim(),
    authorId: actorId,
    createdAt: new Date(),
  });
  await lead.save();
  return lead;
}

// @desc    Export privacy-safe seller CRM leads report in CSV or Excel format
// @layer   Service
// @access  Private (Approved Seller / MANAGE_LEADS Staff)
// Ye function lead service ke 'exportSellerLeads' operation se related hai — buyer leads pipeline aur follow-up dates spreadsheet format mein export karta hai.
export async function exportSellerLeads(sellerTenantId, query = {}) {
  const format = query.format === 'xlsx' ? 'xlsx' : 'csv';
  const { leads } = await listSellerLeads(sellerTenantId, { ...query, page: 1, limit: 500 });

  const columns = [
    { header: 'Buyer Name', key: 'buyerName', width: 22 },
    { header: 'City', key: 'city', width: 16 },
    { header: 'Listing', key: 'listingTitle', width: 32 },
    { header: 'Source', key: 'source', width: 14 },
    { header: 'Status', key: 'status', width: 15 },
    { header: 'Priority', key: 'priority', width: 12 },
    { header: 'Repeat Buyer', key: 'repeatBuyer', width: 14 },
    { header: 'Enquiries', key: 'enquiryCount', width: 12 },
    { header: 'Responses', key: 'responseCount', width: 12 },
    { header: 'Contact (If Consented)', key: 'contact', width: 24 },
    { header: 'Follow Up Date', key: 'followUpAt', width: 18 },
    { header: 'Last Contact', key: 'lastContactAt', width: 18 },
  ];

  const rows = leads.map((l) => ({
    buyerName: l.buyerId?.name || 'Buyer',
    city: l.buyerId?.location?.city || '',
    listingTitle: l.listingId?.title || 'Direct Store Enquiry',
    source: l.source,
    status: l.status,
    priority: l.priority,
    repeatBuyer: l.isRepeatBuyer ? 'Yes' : 'No',
    enquiryCount: l.enquiryCount || 0,
    responseCount: l.responseCount || 0,
    contact: l.contactConsentGranted
      ? l.buyerId?.phone || l.buyerId?.email || l.buyerContactPreview || 'Consented'
      : 'Protected (Chat Only)',
    followUpAt: l.followUpAt ? new Date(l.followUpAt).toISOString().slice(0, 10) : '',
    lastContactAt: l.lastContactAt ? new Date(l.lastContactAt).toISOString().slice(0, 10) : '',
  }));

  return buildExportSpreadsheet({
    sheetName: 'SWAYYSL Buyer Leads',
    columns,
    rows,
    format,
  });
}
