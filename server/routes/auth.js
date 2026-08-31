import { randomUUID } from 'node:crypto';

import { Router } from 'express';

import {
  COOKIE_NAME,
  DEMO_MODE,
  checkPassword,
  clearLoginFailures,
  cookieOptions,
  createSessionToken,
  loginLockRemainingMs,
  recordLoginFailure,
} from '../lib/auth.js';

const router = Router();

/**
 * Public on purpose, and only in demo mode: the password IS the published one,
 * so the login page can prefill it and a judge is one click from the board.
 * With DEMO_MODE off this says nothing at all.
 */
router.get('/demo', (req, res) => {
  if (!DEMO_MODE) return res.json({ demo: false });
  return res.json({ demo: true, password: process.env.APP_PASSWORD });
});

router.post('/login', (req, res) => {
  const ip = req.ip || 'unknown';

  const lockedMs = loginLockRemainingMs(ip);
  if (lockedMs > 0) {
    const minutes = Math.ceil(lockedMs / 60000);
    return res
      .status(429)
      .json({ error: `Too many failed attempts. Please try again in ${minutes} minutes.` });
  }

  if (!checkPassword(req.body?.password)) {
    recordLoginFailure(ip);
    return res.status(401).json({ error: 'Wrong password' });
  }

  clearLoginFailures(ip);
  // In demo mode every login opens a private workspace, so judges trying the
  // board at the same time do not edit each other's notes.
  const claims = DEMO_MODE ? { ws: randomUUID() } : {};
  res.cookie(COOKIE_NAME, createSessionToken(claims), cookieOptions());
  res.json({ ok: true });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
  res.json({ ok: true });
});

export default router;
