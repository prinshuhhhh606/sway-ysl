import mongoose from 'mongoose';

// @desc    Newsletter Subscriber Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema NewsletterSubscriber model ke 'email subscription storage' operation se related hai — footer ya promo se subscribed user emails store karta hai.
const newsletterSubscriberSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    source: {
      type: String,
      default: 'footer',
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export const NewsletterSubscriber = mongoose.model(
  'NewsletterSubscriber',
  newsletterSubscriberSchema
);
