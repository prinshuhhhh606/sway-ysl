import { Router } from 'express';
import { z } from 'zod';
import * as storeController from '../controllers/store.controller.js';
import { authenticate, optionalAuthenticate } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { fastPublicCache } from '../utils/fastCache.js';

const router = Router();

const reportSchema = z.object({
  body: z.object({
    reason: z.string().trim().min(5, 'Provide a reason for reporting').max(500),
  }),
});

router.get(
  '/:username',
  optionalAuthenticate,
  fastPublicCache({ namespace: 'store:', ttlMs: 12000, perUser: true }),
  storeController.getPublicStore
);
router.post('/:username/follow', authenticate, storeController.followStore);
router.post('/:username/contact', authenticate, storeController.contactStore);
router.post('/:username/report', authenticate, validate(reportSchema), storeController.reportStore);

export default router;
