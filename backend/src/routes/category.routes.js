import { Router } from 'express';
import { getCategories } from '../controllers/listing.controller.js';
import { fastPublicCache } from '../utils/fastCache.js';

const router = Router();
// @desc    Fetch active marketplace categories and subcategories (cached in RAM for 60s)
// @route   GET /api/categories
// @access  Public
// Ye route listing module ke 'getCategories' operation se related hai — public browse ke liye categories aur subcategories cached return karta hai.
router.get(
  '/',
  fastPublicCache({
    namespace: 'categories:',
    ttlMs: 60000,
    cacheControl: 'public, max-age=30, stale-while-revalidate=60',
  }),
  getCategories
);

export default router;
