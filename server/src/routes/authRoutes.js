import { Router } from 'express';
import { register, login, logout, me, updatePreferences } from '../controllers/authController.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { authLimiter } from '../middleware/rateLimit.js';

const router = Router();

router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.post('/logout', logout);
router.get('/me', requireAuth, me);
router.patch('/me/preferences', requireAuth, updatePreferences);

export default router;
