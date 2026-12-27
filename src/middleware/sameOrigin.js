// Anti-CSRF for mutations (doc 05 §1): every non-GET request to /api must
// carry an Origin header whose host matches BASE_URL. Browsers always attach
// Origin to fetch() mutations — same-site and cross-site alike — so foreign
// origins are rejected everywhere. Requests without Origin (curl in local
// development, node tests) are tolerated ONLY outside production
// (prompt-04 task 4); in production the header is mandatory.

import { config } from '../config.js';

// Non-mutating verbs skip the check: they cannot change server state.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function hostOf(origin) {
  try {
    return new URL(origin).host;
  } catch {
    return null; // e.g. Origin: "null" or a malformed header
  }
}

export function sameOrigin(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }
  const origin = req.headers.origin;
  if (origin !== undefined && hostOf(origin) === new URL(config.baseUrl).host) {
    return next();
  }
  if (origin === undefined && config.nodeEnv !== 'production') {
    return next();
  }
  return res.status(403).json({
    error: { code: 'BAD_ORIGIN', message: 'La petición proviene de un origen no permitido.' },
  });
}