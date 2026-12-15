import { INVENTORY_STATUSES, LISTING_STATUSES, Listing } from '../models/Listing.js';

function inventoryStatusFor(listing) {
  const quantity = Math.max(0, Number(listing.inventoryQuantity ?? 1));
  const reserved = Math.max(0, Number(listing.reservedQuantity ?? 0));
  if (listing.status === LISTING_STATUSES.SOLD || quantity <= 0) {
    return INVENTORY_STATUSES.SOLD;
  }
  return reserved >= quantity ? INVENTORY_STATUSES.RESERVED : INVENTORY_STATUSES.AVAILABLE;
}

export async function reserveListingQuantity(listingId, quantity) {
  const qty = Math.max(1, Number(quantity) || 1);
  const listing = await Listing.findOneAndUpdate(
    {
      _id: listingId,
      status: LISTING_STATUSES.ACTIVE,
      inventoryStatus: { $ne: INVENTORY_STATUSES.SOLD },
      $expr: {
        $lte: [
          { $add: [{ $ifNull: ['$reservedQuantity', 0] }, qty] },
          { $ifNull: ['$inventoryQuantity', 1] },
        ],
      },
    },
    { $inc: { reservedQuantity: qty } },
    { returnDocument: 'after' }
  );
  if (!listing) return null;

  const fullyReserved =
    Math.max(0, Number(listing.reservedQuantity ?? 0)) >=
    Math.max(0, Number(listing.inventoryQuantity ?? 1));
  const update = {
    $set: {
      status: fullyReserved ? LISTING_STATUSES.RESERVED : LISTING_STATUSES.ACTIVE,
      inventoryStatus: inventoryStatusFor(listing),
    },
  };
  if (fullyReserved) {
    update.$push = {
      statusHistory: {
        status: LISTING_STATUSES.RESERVED,
        actorRole: 'SYSTEM',
        reason: 'Listing inventory was fully reserved',
      },
    };
  }
  return Listing.findOneAndUpdate(
    { _id: listingId, status: LISTING_STATUSES.ACTIVE },
    update,
    { returnDocument: 'after' }
  );
}

export async function releaseListingQuantity(listingId, quantity) {
  const qty = Math.max(1, Number(quantity) || 1);
  let listing = await Listing.findOneAndUpdate(
    {
      _id: listingId,
      status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
      reservedQuantity: { $gte: qty },
    },
    { $inc: { reservedQuantity: -qty } },
    { returnDocument: 'after' }
  );
  if (!listing) {
    listing = await Listing.findOneAndUpdate(
      {
        _id: listingId,
        status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
      },
      { $set: { reservedQuantity: 0 } },
      { returnDocument: 'after' }
    );
  }
  if (!listing) return null;

  const reserved = Math.max(0, Number(listing.reservedQuantity ?? 0));
  const available = Math.max(0, Number(listing.inventoryQuantity ?? 1)) - reserved;
  if (available > 0) {
    const released = await Listing.findOneAndUpdate(
      { _id: listingId, status: LISTING_STATUSES.RESERVED },
      {
        $set: {
          status: LISTING_STATUSES.ACTIVE,
          inventoryStatus: INVENTORY_STATUSES.AVAILABLE,
        },
        $push: {
          statusHistory: {
            status: LISTING_STATUSES.ACTIVE,
            actorRole: 'SYSTEM',
            reason: 'Reserved inventory was released',
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (released) return released;
  }
  return Listing.findOneAndUpdate(
    { _id: listingId, status: LISTING_STATUSES.ACTIVE },
    {
      $set: {
        inventoryStatus: INVENTORY_STATUSES.AVAILABLE,
      },
    },
    { returnDocument: 'after' }
  );
}
