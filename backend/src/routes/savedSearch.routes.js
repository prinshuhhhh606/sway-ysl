import { Router } from 'express';
import { z } from 'zod';
import { SavedSearch } from '../models/SavedSearch.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';

const router = Router();
router.use(authenticate);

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

const updateSavedSearchSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100).optional(),
    alertsEnabled: z.boolean().optional(),
    frequency: z.enum(['INSTANT', 'DAILY', 'WEEKLY']).optional(),
  }),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const items = await SavedSearch.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(50);
    res.status(200).json(new ApiResponse(200, { savedSearches: items }, 'Saved searches fetched'));
  })
);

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

router.patch(
  '/:id',
  validate(updateSavedSearchSchema),
  asyncHandler(async (req, res) => {
    const updated = await SavedSearch.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { $set: req.body },
      { new: true }
    );
    if (!updated) throw new ApiError(404, 'Saved search not found');
    res.status(200).json(new ApiResponse(200, { savedSearch: updated }, 'Saved search updated'));
  })
);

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
