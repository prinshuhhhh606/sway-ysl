import mongoose from 'mongoose';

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
