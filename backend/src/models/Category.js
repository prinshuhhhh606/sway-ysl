import mongoose from 'mongoose';

// @desc    Dynamic Category Attribute Field Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema Category model ke 'custom listing specs definition' operation se related hai — category ke hisaab se listing form ke dynamic fields define karta hai.
const specFieldSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    type: { type: String, enum: ['text', 'number', 'select'], default: 'text' },
    options: { type: [String], default: [] },
    required: { type: Boolean, default: false },
    placeholder: { type: String, default: '' },
  },
  { _id: false }
);

// @desc    Marketplace Product Category Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Category model ke 'hierarchical categories & specs storage' operation se related hai — parent/child categories, icons aur custom spec fields store karta hai.
const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, index: true },
    description: { type: String, default: '' },
    icon: { type: String, default: 'Package' },
    subcategories: { type: [String], default: [] },
    policyNote: { type: String, default: '' },
    specFields: { type: [specFieldSchema], default: [] },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const Category = mongoose.model('Category', categorySchema);
