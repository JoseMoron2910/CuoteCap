// Rate limiting (doc 05 §1): `/auth/*` 10 requests / 10 minutes per IP,
// general `/api` 300 / minute per IP. Both are factories taking overrides so
// tests can verify the wiring with tiny limits (prompt-04 task 4). Responses
// follow the unified error contract: 429 + Retry-After + RATE_LIMITED.

import { rateLimit } from 'express-rate-limit';

/** /auth surface: 10 per 10 minutes, keyed by IP. */
export const AUTH_RATE_LIMIT = Object.freeze({ windowMs: 10 * 60 * 1000, limit: 10 });

/** General /api surface: 300 per minute, keyed by IP. */
export const API_RATE_LIMIT = Object.freeze({ windowMs: 60 * 1000, limit: 300 });

/**
 * Contractual 429 body plus the Retry-After header (doc 05 §1). req.rateLimit
 * is attached by express-rate-limit just before the handler runs.
 */
function rateLimitHandler(req, res, _next, optionsUsed) {
  const resetMs =
    req.rateLimit?.resetTime instanceof Date
      ? req.rateLimit.resetTime.getTime() - Date.now()
      : optionsUsed.windowMs;
  const retryAfterSec = Math.max(1, Math.ceil(resetMs / 1000));
  res.set('Retry-After', String(retryAfterSec));
  return res.status(429).json({
    error: {
      code: 'RATE_LIMITED',
      message: 'Demasiadas peticiones. Vuelve a intentarlo más tarde.',
    },
  });
}

function limiterOptions({ windowMs, limit }) {
  return {
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: rateLimitHandler,
  };
}

/** Rate limiter mounted on /auth ({ windowMs, limit } overridable for tests). */
export function createAuthRateLimit(overrides = {}) {
  return rateLimit({ ...limiterOptions(AUTH_RATE_LIMIT), ...overrides });
}

/** Rate limiter mounted on /api ({ windowMs, limit } overridable for tests). */
export function createApiRateLimit(overrides = {}) {
  return rateLimit({ ...limiterOptions(API_RATE_LIMIT), ...overrides });
}

/**
 * Write surface (PUT/DELETE /api/today): 60 writes / 5 minutes keyed by
 * IP+user (doc 05 §1) — twenty coworkers behind one NAT get sixty shots each
 * instead of sharing, and one restless user cannot starve them all.
 */
export const WRITE_RATE_LIMIT = Object.freeze({ windowMs: 5 * 60 * 1000, limit: 60 });

/**
 * keyGenerator of the write limiter: `ip|userId` (doc 05 §1). The limiter
 * mounts after requireAuth, so real requests always carry req.user; the
 * 'anon' branch only keeps the middleware usable in isolated unit probes.
 */
export function writeRateKey(req) {
  const userId = req.isAuthenticated?.() && req.user ? req.user.id : 'anon';
  return `${req.ip}|${userId}`;
}

/** Write limiter of /api/today ({ windowMs, limit } overridable for tests). */
export function createWriteRateLimit(overrides = {}) {
  return rateLimit({
    ...limiterOptions(WRITE_RATE_LIMIT),
    keyGenerator: writeRateKey,
    ...overrides,
  });
}