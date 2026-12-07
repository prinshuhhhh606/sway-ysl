import mongoose from 'mongoose';

export const OFFER_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  COUNTERED: 'COUNTERED',
  EXPIRED: 'EXPIRED',
  WITHDRAWN: 'WITHDRAWN',
});

const offerHistorySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    actorRole: { type: String, enum: ['BUYER', 'SELLER', 'SYSTEM'], required: true },
    price: { type: Number, min: 0, default: null },
    note: { type: String, trim: true, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const offerSchema = new mongoose.Schema(
  {
    listingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Listing',
      required: true,
      index: true,
    },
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
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      default: null,
    },
    originalListingPrice: { type: Number, required: true, min: 0 },
    offeredPrice: { type: Number, required: true, min: 1 },
    counterPrice: { type: Number, min: 1, default: null },
    quantity: { type: Number, default: 1, min: 1 },
    note: { type: String, trim: true, default: '', maxlength: 500 },
    sellerNote: { type: String, trim: true, default: '', maxlength: 500 },
    status: {
      type: String,
      enum: Object.values(OFFER_STATUSES),
      default: OFFER_STATUSES.PENDING,
      index: true,
    },
    expiresAt: { type: Date, required: true, index: true },
    respondedAt: { type: Date, default: null },
    history: { type: [offerHistorySchema], default: [] },
  },
  { timestamps: true }
);

offerSchema.index({ sellerId: 1, status: 1, createdAt: -1 });
offerSchema.index({ listingId: 1, status: 1 });

export const Offer = mongoose.model('Offer', offerSchema);
