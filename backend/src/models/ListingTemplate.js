import mongoose from 'mongoose';

// @desc    Reusable Seller Listing Template Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema ListingTemplate model ke 'reusable listing drafts' operation se related hai — sellers ke baar-baar use hone wale listing templates store karta hai.
const listingTemplateSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    category: { type: String, required: true, trim: true },
    subcategory: { type: String, trim: true, default: '' },
    brand: { type: String, trim: true, default: '' },
    condition: { type: String, default: 'Good' },
    priceType: { type: String, enum: ['Fixed', 'Negotiable'], default: 'Negotiable' },
    descriptionTemplate: { type: String, trim: true, default: '', maxlength: 4000 },
    location: {
      state: { type: String, default: '' },
      city: { type: String, default: '' },
      area: { type: String, default: '' },
      pincode: { type: String, default: '' },
    },
    specifications: { type: mongoose.Schema.Types.Mixed, default: {} },
    tags: { type: [String], default: [] },
  },
  { timestamps: true }
);

export const ListingTemplate = mongoose.model('ListingTemplate', listingTemplateSchema);
