import mongoose from 'mongoose';

// @desc    Buyer Lead Status Lifecycle Enum
// @layer   Model / Constants
// @access  Internal (CRM Workflow)
// Ye constants BuyerLead model ke 'lead status enum' operation se related hai — seller CRM me buyer inquiry ke stages (NEW, CONTACTED, etc.) define karta hai.
export const LEAD_STATUSES = Object.freeze({
  NEW: 'NEW',
  CONTACTED: 'CONTACTED',
  NEGOTIATING: 'NEGOTIATING',
  CONVERTED: 'CONVERTED',
  LOST: 'LOST',
});

// @desc    Buyer Lead Priority Levels Enum
// @layer   Model / Constants
// @access  Internal (CRM Priority)
// Ye constants BuyerLead model ke 'lead priority enum' operation se related hai — lead follow-up urgency levels define karta hai.
export const LEAD_PRIORITIES = Object.freeze({
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
});

// @desc    Seller Follow-Up Note Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema BuyerLead model ke 'lead notes attachment' operation se related hai — seller ya staff dwara lead par likhe gaye internal notes store karta hai.
const leadNoteSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true, maxlength: 800 },
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

// @desc    Seller CRM Buyer Lead Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema BuyerLead model ke 'buyer inquiry management' operation se related hai — seller ko mile buyer leads, priority, status aur notes store karta hai.
const buyerLeadSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    buyerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    listingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Listing',
      default: null,
      index: true,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      default: null,
    },
    source: {
      type: String,
      enum: ['ENQUIRY', 'OFFER', 'ORDER', 'STORE', 'PROFILE_CONTACT'],
      default: 'ENQUIRY',
    },
    status: {
      type: String,
      enum: Object.values(LEAD_STATUSES),
      default: LEAD_STATUSES.NEW,
      index: true,
    },
    priority: {
      type: String,
      enum: Object.values(LEAD_PRIORITIES),
      default: LEAD_PRIORITIES.MEDIUM,
      index: true,
    },
    contactConsentGranted: { type: Boolean, default: false },
    buyerContactPreview: { type: String, default: '' },
    lastContactAt: { type: Date, default: Date.now, index: true },
    followUpAt: { type: Date, default: null, index: true },
    enquiryCount: { type: Number, default: 1, min: 0 },
    responseCount: { type: Number, default: 0, min: 0 },
    isRepeatBuyer: { type: Boolean, default: false },
    notes: { type: [leadNoteSchema], default: [] },
  },
  { timestamps: true }
);

buyerLeadSchema.index({ sellerId: 1, buyerId: 1, listingId: 1 }, { unique: true });
buyerLeadSchema.index({ sellerId: 1, status: 1, lastContactAt: -1 });

export const BuyerLead = mongoose.model('BuyerLead', buyerLeadSchema);
