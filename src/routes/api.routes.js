// /api surface (doc 05 §3): session-protected JSON. Phase 4 ships the scaffold
// — `sameOrigin` on mutations, `POST /api/auth/logout` and `GET /api/me`, the
// first protected route (it exercises the whole F4 scaffolding); phase 5 adds
// the data endpoints on top of it.

import { Router } from 'express';

import { config } from '../config.js';
import { appToday } from '../lib/tz.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { sameOrigin } from '../middleware/sameOrigin.js';

export function createApiRouter() {
  const router = Router();

  // Anti-CSRF: every mutation of /api must come from our own origin
  // (doc 05 §1). GETs pass through untouched by this middleware. It runs
  // BEFORE requireAuth, matching the pipeline of doc 02 §6.
  router.use(sameOrigin);

  // Destroy session → 204 (doc 05 §2). Requires an active session: 401 first.
  router.post('/auth/logout', requireAuth, (req, res, next) => {
    req.logout((logoutErr) => {
      if (logoutErr) {
        return next(logoutErr);
      }
      return req.session.destroy((destroyErr) => {
        if (destroyErr) {
          return next(destroyErr);
        }
        return res.status(204).end();
      });
    });
  });

  // GET /api/me (doc 05 §3): the exact contract — user, today, serverNowUtc,
  // registeredOn (Madrid date of the UTC created_at, doc 03 §1) and maxChars.
  router.get('/me', requireAuth, (req, res) => {
    const user = req.user;
    return res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        pictureUrl: user.picture_url,
      },
      today: appToday(new Date(), config.appTimezone),
      serverNowUtc: new Date().toISOString(),
      registeredOn: appToday(new Date(user.created_at), config.appTimezone),
      maxChars: config.phraseMaxChars,
    });
  });

  return router;
}