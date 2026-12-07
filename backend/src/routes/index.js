import { Router } from 'express';
import { mountAllProjectApis } from '../all-apis/allProjectApis.js';

const router = Router();
mountAllProjectApis(router);

export default router;
