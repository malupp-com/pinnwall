import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { DATA_DIR } from './storage.js';

export const COOKIE_NAME = 'sid';
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * Demo mode publishes the password and hands every session its own workspace,
 * so several judges can try the board at the same time without colliding.
 */
export const DEMO_MODE = process.env.DEMO_MODE === '1' || process.env.DEMO_MODE === 'true';

const MAX_FAILS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

let passwordDigest = null;
let secret = null;

/**
 * Loads the password and the signing secret. Missing APP_PASSWORD throws on
 * purpose - falling back to "open" would be exactly the bug this file prevents.
 */
export function initAuth() {
  const password = process.env.APP_PASSWORD;
  if (!password) {
    throw new Error(
      'APP_PASSWORD is not set. The app does not start without a password - ' +
      'run it e.g. with `APP_PASSWORD=secret npm start` (see .env.example).',
    );
  }
  passwordDigest = sha256(password);
  secret = loadSecret();
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

/**
 * Secret from the environment, otherwise generated once and stored in the
 * data/ volume, so sessions survive a redeploy as long as the volume stays.
 */
function loadSecret() {
  if (process.env.SESSION_SECRET) return Buffer.from(process.env.SESSION_SECRET, 'utf8');

  const file = path.join(DATA_DIR, '.session-secret');
  try {
    return fs.readFileSync(file);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const generated = crypto.randomBytes(32);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(file, generated, { mode: 0o600 });
  return generated;
}

export function checkPassword(input) {
  if (typeof input !== 'string' || input.length === 0) return false;
  // Digests are always 32 bytes -> timingSafeEqual never throws and leaks no length.
  return crypto.timingSafeEqual(sha256(input), passwordDigest);
}

/* ------------------------------ Cookie --------------------------------- */

function sign(payloadB64) {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

export function createSessionToken(claims = {}) {
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({ ...claims, iat: now, exp: now + SESSION_MAX_AGE_MS }),
    'utf8',
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

/** Returns the decoded payload for a valid token, otherwise null. */
export function verifySessionToken(token) {
  if (typeof token !== 'string') return null;
  const [payloadB64, signature] = token.split('.');
  if (!payloadB64 || !signature) return null;

  const expected = Buffer.from(sign(payloadB64), 'utf8');
  const given = Buffer.from(signature, 'utf8');
  if (expected.length !== given.length) return null;
  if (!crypto.timingSafeEqual(expected, given)) return null;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (typeof payload?.exp !== 'number' || Date.now() >= payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_MAX_AGE_MS,
    path: '/',
  };
}

/* ---------------------------- Rate limit -------------------------------- */

const attempts = new Map(); // ip -> { fails, until }

export function loginLockRemainingMs(ip) {
  const entry = attempts.get(ip);
  if (!entry || !entry.until) return 0;
  const remaining = entry.until - Date.now();
  if (remaining <= 0) {
    attempts.delete(ip);
    return 0;
  }
  return remaining;
}

export function recordLoginFailure(ip) {
  const entry = attempts.get(ip) || { fails: 0, until: 0 };
  entry.fails += 1;
  if (entry.fails >= MAX_FAILS) entry.until = Date.now() + LOCKOUT_MS;
  attempts.set(ip, entry);
}

export function clearLoginFailures(ip) {
  attempts.delete(ip);
}

/* ---------------------------- Middleware -------------------------------- */

export function requireAuth(req, res, next) {
  const session = verifySessionToken(req.cookies?.[COOKIE_NAME]);
  if (session) {
    req.session = session;
    return next();
  }

  if (req.path.startsWith('/api/')) {
    return res.status(401).json({ error: 'Not signed in' });
  }
  return res.redirect(302, '/login.html');
}

/**
 * Minimal CSRF protection: writing requests have to come from our own origin.
 * Together with sameSite=lax that is enough for the single-user case.
 */
export function sameOriginOnly(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();

  const origin = req.get('origin');
  if (!origin) return next(); // curl and friends send no Origin
  try {
    if (new URL(origin).host === req.get('host')) return next();
  } catch { /* broken Origin header -> reject */ }
  return res.status(403).json({ error: 'Invalid origin' });
}
