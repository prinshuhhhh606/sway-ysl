import { Router } from 'express';
import { z } from 'zod';
import { SavedSearch } from '../models/SavedSearch.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import { USER_ROLES } from '../models/User.js';
import { validate } from '../middleware/validate.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { requireCustomerPanel } from '../middleware/panel.middleware.js';

const router = Router();
// @desc    Require authenticated active BUYER account for all saved search endpoints
// @layer   Router Middleware
// @access  Private (Buyer)
// Ye middleware saved search alerts routes par active BUYER authentication verify karta hai.
router.use(
  authenticate,
  requireActiveAccount,
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER)
);

// @desc    Validation schema for creating a saved search filter and alert subscription
// @layer   Validator Schema
// @access  Internal
// Ye schema search filters (query, category, city, price range, radiusKm) aur alert frequency validate karta hai.
const createSavedSearchSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100),
    query: z.string().trim().max(140).optional().default(''),
    category: z.string().trim().max(80).optional().default('ALL'),
    city: z.string().trim().max(80).optional().default(''),
    state: z.string().trim().max(80).optional().default(''),
    pincode: z.string().trim().max(12).optional().default(''),
    condition: z.string().trim().max(40).optional().default('ALL'),
    minPrice: z.coerce.number().min(0).nullable().optional(),
    maxPrice: z.coerce.number().min(0).nullable().optional(),
    radiusKm: z.coerce.number().min(1).max(500).nullable().optional(),
    lat: z.coerce.number().nullable().optional(),
    lng: z.coerce.number().nullable().optional(),
    alertsEnabled: z.boolean().optional().default(true),
    frequency: z.enum(['INSTANT', 'DAILY', 'WEEKLY']).optional().default('INSTANT'),
  }),
});

// @desc    Validation schema for toggling or updating saved search alert preferences
// @layer   Validator Schema
// @access  Internal
// Ye schema saved search ka title, alertsEnabled toggle aur notification frequency validate karta hai.
const updateSavedSearchSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100).optional(),
    alertsEnabled: z.boolean().optional(),
    frequency: z.enum(['INSTANT', 'DAILY', 'WEEKLY']).optional(),
  }),
});

// @desc    Get all saved searches configured by the logged-in buyer
// @route   GET /api/saved-searches
// @access  Private (Buyer)
// Ye route savedSearch module ke 'getSavedSearches' operation se related hai — buyer ki saved search preferences list karta hai.
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const items = await SavedSearch.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(50);
    res.status(200).json(new ApiResponse(200, { savedSearches: items }, 'Saved searches fetched'));
  })
);

// @desc    Save a new marketplace search filter with alert preferences and immediate match count
// @route   POST /api/saved-searches
// @access  Private (Buyer)
// Ye route savedSearch module ke 'createSavedSearch' operation se related hai — buyer search filters save karke abhi kitni ACTIVE listings match karti hain count karta hai.
router.post(
  '/',
  validate(createSavedSearchSchema),
  asyncHandler(async (req, res) => {
    const savedSearch = await SavedSearch.create({
      userId: req.user._id,
      ...req.body,
    });

    // Compute immediate active listing match count cleanly without duplicate alerts
    const filter = { status: LISTING_STATUSES.ACTIVE };
    if (savedSearch.category && savedSearch.category !== 'ALL') {
      filter.category = savedSearch.category;
    }
    if (savedSearch.city) {
      filter['location.city'] = new RegExp(
        savedSearch.city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i'
      );
    }
    const currentMatchCount = await Listing.countDocuments(filter);

    res
      .status(201)
      .json(
        new ApiResponse(
          201,
          { savedSearch, currentMatchCount },
          'Saved search & alert preferences stored'
        )
      );
  })
);

// @desc    Update saved search name, alert toggle, or frequency
// @route   PATCH /api/saved-searches/:id
// @access  Private (Buyer Owner)
// Ye route savedSearch module ke 'updateSavedSearch' operation se related hai — buyer ki existing saved search settings update karta hai.
router.patch(
  '/:id',
  validate(updateSavedSearchSchema),
  asyncHandler(async (req, res) => {
    const updated = await SavedSearch.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { $set: req.body },
      { returnDocument: 'after' }
    );
    if (!updated) throw new ApiError(404, 'Saved search not found');
    res.status(200).json(new ApiResponse(200, { savedSearch: updated }, 'Saved search updated'));
  })
);

// @desc    Delete a saved search subscription
// @route   DELETE /api/saved-searches/:id
// @access  Private (Buyer Owner)
// Ye route savedSearch module ke 'deleteSavedSearch' operation se related hai — saved search record DB se permanently remove karta hai.
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const removed = await SavedSearch.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id,
    });
    if (!removed) throw new ApiError(404, 'Saved search not found');
    res.status(200).json(new ApiResponse(200, { deleted: true }, 'Saved search deleted'));
  })
);

export default router;
