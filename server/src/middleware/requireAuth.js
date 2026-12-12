import mongoose from 'mongoose';
import { httpError } from '../utils/httpError.js';

// Guard for every private route. express-session has already read the cookie
// and loaded req.session; a logged-in student has a userId in it.
// Controllers then use req.userId to only ever touch the student's own data.
export function requireAuth(req, res, next) {
  const userId = req.session?.userId;
  if (!userId || !mongoose.isValidObjectId(userId)) {
    return next(httpError(401, 'Connectez-vous pour continuer.', 'AUTH_REQUIRED'));
  }
  req.userId = userId;
  next();
}
