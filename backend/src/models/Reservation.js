import mongoose from 'mongoose';

// @desc    Inventory Reservation Lifecycle Statuses Enum
// @layer   Model / Constants
// @access  Internal (Stock Locking)
// Ye constants Reservation model ke 'stock hold status enum' operation se related hai — temporary checkout/offer hold ke active, released, expired aur converted states define karta hai.
export const RESERVATION_STATUSES = Object.freeze({
  ACTIVE: 'ACTIVE',
  RELEASED: 'RELEASED',
  EXPIRED: 'EXPIRED',
  CONVERTED_TO_ORDER: 'CONVERTED_TO_ORDER',
});

// @desc    Temporary Listing Inventory Hold Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Reservation model ke 'temporary inventory lock storage' operation se related hai — buyer/offer ke liye quantity reserve aur automatic expiration time store karta hai.
const reservationSchema = new mongoose.Schema(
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
      default: null,
      index: true,
    },
    offerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Offer',
      default: null,
    },
    quantity: { type: Number, default: 1, min: 1 },
    note: { type: String, trim: true, default: '', maxlength: 400 },
    status: {
      type: String,
      enum: Object.values(RESERVATION_STATUSES),
      default: RESERVATION_STATUSES.ACTIVE,
      index: true,
    },
    expiresAt: { type: Date, required: true, index: true },
    releasedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const Reservation = mongoose.model('Reservation', reservationSchema);
