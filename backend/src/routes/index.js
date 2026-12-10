import { Router } from 'express';
import { mountAllProjectApis } from '../all-apis/allProjectApis.js';

const router = Router();
// @desc    Master API router mounting all feature routes under /api and /api/v1
// @layer   Route Registry
// @access  Public / Mixed (per mounted sub-router)
// Ye router project ke saare modular API sub-routers ko central entry point par mount karta hai.
mountAllProjectApis(router);

export default router;
