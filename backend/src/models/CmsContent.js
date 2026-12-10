import mongoose from 'mongoose';

// @desc    CMS Dynamic Page Content Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema CmsContent model ke 'static/CMS pages storage' operation se related hai — banners, FAQs, policies aur editable site sections store karta hai.
const cmsContentSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    summary: { type: String, trim: true, default: '', maxlength: 400 },
    content: { type: String, trim: true, default: '' },
    category: {
      type: String,
      enum: ['PAGE', 'GUIDE', 'POLICY', 'FAQ', 'BANNER'],
      default: 'PAGE',
    },
    seoTitle: { type: String, trim: true, default: '', maxlength: 160 },
    seoDescription: { type: String, trim: true, default: '', maxlength: 320 },
    status: {
      type: String,
      enum: ['DRAFT', 'PUBLISHED', 'SCHEDULED'],
      default: 'PUBLISHED',
      index: true,
    },
    publishAt: { type: Date, default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

export const CmsContent = mongoose.model('CmsContent', cmsContentSchema);
