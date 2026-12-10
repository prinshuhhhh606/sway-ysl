import mongoose from 'mongoose';

// @desc    Buyer-to-Seller Storefront Follow Relation Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema SellerFollow model ke 'seller follower mapping' operation se related hai — kaunsa buyer kis seller ko follow karta hai uska unique relation store karta hai.
const sellerFollowSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    followerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
  },
  { timestamps: true }
);

sellerFollowSchema.index({ sellerId: 1, followerId: 1 }, { unique: true });

export const SellerFollow = mongoose.model('SellerFollow', sellerFollowSchema);
