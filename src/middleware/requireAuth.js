// 401 gate for protected routes (doc 05 §1). passport decorates every request
// with `isAuthenticated()` once initialize()/session() are mounted.

/** Rejects sessionless requests in the unified NOT_AUTHENTICATED contract. */
export function requireAuth(req, res, next) {
  if (req.isAuthenticated()) {
    return next();
  }
  return res.status(401).json({
    error: {
      code: 'NOT_AUTHENTICATED',
      message: 'Necesitas una sesión activa. Inicia sesión con Google.',
    },
  });
}