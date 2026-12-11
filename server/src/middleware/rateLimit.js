import { rateLimit } from 'express-rate-limit';

// Slows down password guessing: at most 10 failed login or register attempts
// per IP address every 15 minutes. Counters live in memory (one Express instance).
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT) || 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true, // only failed attempts count
  handler: (req, res) => {
    res.status(429).json({
      error: 'Trop de tentatives. Réessayez dans quelques minutes.',
      code: 'TOO_MANY_ATTEMPTS',
    });
  },
});
