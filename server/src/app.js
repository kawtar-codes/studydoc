import express from 'express';
import mongoose from 'mongoose';
import session from 'express-session';
import authRoutes from './routes/authRoutes.js';
import cardSetRoutes from './routes/cardSetRoutes.js';
import cardRoutes from './routes/cardRoutes.js';
import courseRoutes from './routes/courseRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import documentRoutes from './routes/documentRoutes.js';
import noteRoutes from './routes/noteRoutes.js';
import { requireAuth } from './middleware/requireAuth.js';

const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Builds the Express application without starting it.
// index.js gives it a real MongoDB session store and calls listen();
// the API tests build their own instance on a random port.
export function createApp({ sessionStore, sessionSecret, secureCookie = false }) {
  const app = express();
  app.disable('x-powered-by');

  // Behind nginx (Docker) the browser talks HTTPS/HTTP to nginx, not to us:
  // trust its X-Forwarded-* headers so secure cookies and req.ip work.
  app.set('trust proxy', 1);

  app.use(express.json());

  // The session cookie: an opaque random id. The browser sends it back
  // automatically on every /api request (same origin), and Express finds
  // the matching session (with the userId inside) in MongoDB.
  app.use(
    session({
      name: 'studydoc.sid',
      secret: sessionSecret,
      store: sessionStore,
      resave: false,
      saveUninitialized: false, // no cookie until someone logs in
      rolling: true, // each request pushes the expiry back
      cookie: {
        httpOnly: true, // JavaScript in the page cannot read it
        sameSite: 'lax', // not sent on cross-site POSTs (CSRF protection)
        secure: secureCookie, // true when served over HTTPS
        maxAge: ONE_WEEK_MS,
      },
    })
  );

  app.get('/api/health', (req, res) => {
    const dbConnected = mongoose.connection.readyState === 1;
    res.json({ status: 'ok', db: dbConnected ? 'connected' : 'disconnected' });
  });

  app.use('/api/auth', authRoutes);

  // Everything below needs a logged-in student.
  app.use('/api/courses', requireAuth, courseRoutes);
  app.use('/api/documents', requireAuth, documentRoutes);
  app.use('/api/notes', requireAuth, noteRoutes);
  app.use('/api/cards', requireAuth, cardRoutes);
  app.use('/api/card-sets', requireAuth, cardSetRoutes);
  app.use('/api/dashboard', requireAuth, dashboardRoutes);

  // 404: runs only if no route above matched
  app.use((req, res) => {
    res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' });
  });

  // Error handler: Express recognizes it by its 4 parameters
  app.use((err, req, res, next) => {
    // The response already started (e.g. a file stream broke halfway):
    // too late for a JSON error, let Express close the connection.
    if (res.headersSent) return next(err);

    // A body that is not valid JSON: the parser's English text is replaced
    // by a stable code like every other error.
    if (err.type === 'entity.parse.failed') {
      return res
        .status(400)
        .json({ error: 'Le corps de la requête n’est pas un JSON valide.', code: 'INVALID_JSON' });
    }

    const status = err.status || (err.name === 'ValidationError' ? 400 : 500);
    if (status >= 500) console.error(err);

    // 4xx messages are safe to show. A 5xx message is hidden unless the code
    // that created the error marked it with `expose = true`.
    const expose = status < 500 || err.expose === true;

    let message = expose ? err.message : 'Internal server error';
    let code = typeof err.code === 'string' ? err.code : undefined;
    if (err.name === 'ValidationError') {
      // Mongoose validation: show the first field's message in French if we wrote one
      message = Object.values(err.errors)[0]?.message ?? 'Données invalides.';
      code = 'VALIDATION_ERROR';
    }

    const body = { error: message };
    if (expose && code) body.code = code;
    res.status(status).json(body);
  });

  return app;
}
