import mongoose from 'mongoose';

// @desc    Buyer-to-Seller Marketplace Review Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Review model ke 'buyer rating & feedback storage' operation se related hai — verified order/listing par buyer ki 1-5 star rating aur comment store karta hai.
const reviewSchema = new mongoose.Schema(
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
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
    },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, default: '', maxlength: 1000 },
  },
  { timestamps: true }
);

reviewSchema.index({ sellerId: 1, buyerId: 1, listingId: 1 }, { unique: true, sparse: true });

export const Review = mongoose.model('Review', reviewSchema);
