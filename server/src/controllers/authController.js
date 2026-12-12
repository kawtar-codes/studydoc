import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import { httpError } from '../utils/httpError.js';

const BCRYPT_COST = 12; // 2^12 rounds: ~250 ms per hash, slow on purpose for attackers
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 72; // bcrypt ignores everything after 72 bytes
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Same message whether the e-mail or the password is wrong:
// an attacker must not learn which e-mails have an account.
const badCredentials = () =>
  httpError(401, 'E-mail ou mot de passe incorrect.', 'INVALID_CREDENTIALS');

const readString = (value) => (typeof value === 'string' ? value : '');

// Starts a fresh session for this user. regenerate() gives a new session id,
// so an id an attacker planted before login is useless afterwards.
function logIn(req, user) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = user._id.toString();
      req.session.save((saveErr) => (saveErr ? reject(saveErr) : resolve()));
    });
  });
}

// POST /api/auth/register   { name, email, password }
export async function register(req, res) {
  const name = readString(req.body?.name).trim();
  const email = readString(req.body?.email).trim().toLowerCase();
  const password = readString(req.body?.password);

  if (!name) throw httpError(400, 'Le nom est obligatoire.', 'NAME_REQUIRED');
  if (!EMAIL_PATTERN.test(email)) {
    throw httpError(400, 'Adresse e-mail invalide.', 'INVALID_EMAIL');
  }
  if (password.length < MIN_PASSWORD) {
    throw httpError(
      400,
      `Le mot de passe doit contenir au moins ${MIN_PASSWORD} caractères.`,
      'WEAK_PASSWORD'
    );
  }
  if (Buffer.byteLength(password) > MAX_PASSWORD) {
    throw httpError(400, 'Le mot de passe est trop long.', 'PASSWORD_TOO_LONG');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  let user;
  try {
    user = await User.create({ name, email, passwordHash });
  } catch (err) {
    if (err.code === 11000) {
      // Unique index on email: two requests at the same time cannot both win
      throw httpError(409, 'Un compte existe déjà avec cette adresse e-mail.', 'EMAIL_TAKEN');
    }
    throw err;
  }

  await logIn(req, user);
  res.status(201).json(user);
}

// POST /api/auth/login   { email, password }
export async function login(req, res) {
  const email = readString(req.body?.email).trim().toLowerCase();
  const password = readString(req.body?.password);
  if (!email || !password) throw badCredentials();

  const user = await User.findOne({ email });
  // bcrypt.compare re-hashes the attempt with the stored salt and compares
  const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!ok) throw badCredentials();

  await logIn(req, user);
  res.json(user);
}

// POST /api/auth/logout
export async function logout(req, res) {
  await new Promise((resolve, reject) =>
    req.session.destroy((err) => (err ? reject(err) : resolve()))
  );
  res.clearCookie('studydoc.sid');
  res.status(204).end();
}

// GET /api/auth/me   → the logged-in user, or 401
export async function me(req, res) {
  const user = await User.findById(req.userId);
  if (!user) {
    // The account was deleted while the session was still alive
    await new Promise((resolve) => req.session.destroy(() => resolve()));
    throw httpError(401, 'Connectez-vous pour continuer.', 'AUTH_REQUIRED');
  }
  res.json(user);
}
