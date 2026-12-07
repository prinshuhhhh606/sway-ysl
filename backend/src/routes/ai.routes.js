import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import * as aiController from '../controllers/ai.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { USER_ROLES } from '../models/User.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';

const router = Router();

const aiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    success: false,
    statusCode: 429,
    message: 'AI assistant rate limit reached. Please wait a minute.',
  },
});

router.use(
  authenticate,
  authorizeRoles(USER_ROLES.USER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  resolveSellerTenant,
  requireStaffPermission(STAFF_PERMISSIONS.USE_AI),
  aiRateLimiter
);

const createAiSchema = z.object({
  body: z.object({
    rawNotes: z.string().trim().max(1500).optional(),
    title: z.string().trim().max(140).optional(),
    brand: z.string().trim().max(80).optional(),
    model: z.string().trim().max(80).optional(),
    condition: z.string().trim().max(40).optional(),
    category: z.string().trim().max(80).optional(),
    language: z.enum(['en', 'hi']).optional().default('en'),
  }),
});

const priceAdviceSchema = z.object({
  body: z.object({
    category: z.string().trim().min(2),
    brand: z.string().trim().max(80).optional(),
    condition: z.string().trim().max(40).optional(),
    ageOfProduct: z.string().trim().max(60).optional(),
    askingPrice: z.coerce.number().min(0).optional(),
  }),
});

router.get('/status', aiController.getStatus);
router.post('/listing/create', validate(createAiSchema), aiController.createListingWithAi);
router.post('/listing/price-advice', validate(priceAdviceSchema), aiController.priceAdvice);
router.post('/listing/analyze-image', aiController.analyzeImage);
router.post('/seller/performance-advice', aiController.performanceAdvice);
router.post('/chat/reply', aiController.chatReply);

export default router;
