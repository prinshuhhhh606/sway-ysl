import { Router } from 'express';
import { getCategories } from '../controllers/listing.controller.js';
import { fastPublicCache } from '../utils/fastCache.js';

const router = Router();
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
