import { Router } from 'express';

import {
  COOKIE_NAME,
  checkPassword,
  clearLoginFailures,
  cookieOptions,
  createSessionToken,
  loginLockRemainingMs,
  recordLoginFailure,
} from '../lib/auth.js';

const router = Router();

router.post('/login', (req, res) => {
  const ip = req.ip || 'unknown';

  const lockedMs = loginLockRemainingMs(ip);
  if (lockedMs > 0) {
    const minutes = Math.ceil(lockedMs / 60000);
    return res
      .status(429)
      .json({ error: `Zu viele Fehlversuche. Bitte in ${minutes} Minuten erneut versuchen.` });
  }

  if (!checkPassword(req.body?.password)) {
    recordLoginFailure(ip);
    return res.status(401).json({ error: 'Falsches Passwort' });
  }

  clearLoginFailures(ip);
  res.cookie(COOKIE_NAME, createSessionToken(), cookieOptions());
  res.json({ ok: true });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
  res.json({ ok: true });
});

export default router;
