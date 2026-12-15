import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import * as aiController from '../controllers/ai.controller.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { requireApprovedSeller } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { requireSellerPanel } from '../middleware/panel.middleware.js';

const router = Router();

// @desc    Rate limiter throttling AI assistant requests per minute (skipped in test env)
// @layer   Router Middleware
// @access  Private (AI-Enabled Seller)
// Ye limiter seller AI APIs ko abuse aur excessive token usage se bachane ke liye 20 req/min cap lagata hai.
const aiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  // @desc    Disable AI rate limiter when running automated test suite
  // @layer   Config Callback
  // @access  Internal
  // Ye callback test environment ke dauran rate limit skip karta hai.
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    success: false,
    statusCode: 429,
    message: 'AI assistant rate limit reached. Please wait a minute.',
  },
});

// @desc    Enforce auth, tenant resolution, seller approval, USE_AI permission & rate limit on AI routes
// @layer   Router Middleware
// @access  Private (Approved Seller / USE_AI Staff)
// Ye middleware AI routes par active account, approved seller aur USE_AI staff permission verify karta hai.
router.use(
  authenticate,
  requireActiveAccount,
  requireSellerPanel,
  resolveSellerTenant,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.USE_AI),
  aiRateLimiter
);

// @desc    Validation schema for AI-generated product title, tags, and description drafts
// @layer   Validator Schema
// @access  Internal
// Ye schema AI listing generator ke rawNotes, brand, model, condition aur language fields validate karta hai.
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

// @desc    Validation schema for AI resale market price recommendation requests
// @layer   Validator Schema
// @access  Internal
// Ye schema price-advice ke liye category, brand, condition, age aur askingPrice validate karta hai.
const priceAdviceSchema = z.object({
  body: z.object({
    category: z.string().trim().min(2),
    brand: z.string().trim().max(80).optional(),
    condition: z.string().trim().max(40).optional(),
    ageOfProduct: z.string().trim().max(60).optional(),
    askingPrice: z.coerce.number().min(0).optional(),
  }),
});

// @desc    Check AI provider configuration status and available capabilities
// @route   GET /api/ai/status
// @access  Private (Approved Seller / USE_AI Staff)
// Ye route ai module ke 'getStatus' operation se related hai — configured Gemini/OpenAI provider readiness status batata hai.
router.get('/status', aiController.getStatus);

// @desc    Generate SEO title, highlights, and description using AI for a seller listing
// @route   POST /api/ai/listing/create
// @access  Private (Approved Seller / USE_AI Staff)
// Ye route ai module ke 'createListingWithAi' operation se related hai — rough product notes se structured listing draft generate karta hai.
router.post('/listing/create', validate(createAiSchema), aiController.createListingWithAi);

// @desc    Suggest competitive second-hand resale price band using AI & comps
// @route   POST /api/ai/listing/price-advice
// @access  Private (Approved Seller / USE_AI Staff)
// Ye route ai module ke 'priceAdvice' operation se related hai — product condition aur category ke hisaab se fair market price suggest karta hai.
router.post('/listing/price-advice', validate(priceAdviceSchema), aiController.priceAdvice);

// @desc    Analyze uploaded product image URL/base64 for condition & category hints
// @route   POST /api/ai/listing/analyze-image
// @access  Private (Approved Seller / USE_AI Staff)
// Ye route ai module ke 'analyzeImage' operation se related hai — product photo scan karke quality tips aur attribute hints deta hai.
router.post('/listing/analyze-image', aiController.analyzeImage);

// @desc    Generate AI coaching advice for improving seller conversion & views
// @route   POST /api/ai/seller/performance-advice
// @access  Private (Approved Seller / USE_AI Staff)
// Ye route ai module ke 'performanceAdvice' operation se related hai — seller analytics metrics padhkar actionable growth tips suggest karta hai.
router.post('/seller/performance-advice', aiController.performanceAdvice);

// @desc    Generate smart context-aware chat reply suggestions for buyer inquiries
// @route   POST /api/ai/chat/reply
// @access  Private (Approved Seller / USE_AI Staff)
// Ye route ai module ke 'chatReply' operation se related hai — buyer conversation context ke mutabik professional quick reply draft karta hai.
router.post('/chat/reply', aiController.chatReply);

export default router;
