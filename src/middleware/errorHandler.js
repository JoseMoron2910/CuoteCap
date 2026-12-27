import { randomUUID } from 'node:crypto';

// Unified JSON error contract (doc 05 §1): { "error": { "code", "message" } }.

// Domain errors → contracted HTTP status (doc 05 §1). 401 (requireAuth), 404
// (notFound) and 429 (the limiter handler) are answered directly at their
// source; this map covers what must CROSS layers: DayRolled (F3), Sealed (F3)
// and InvalidInput — the zod bridge of the F5 routes.
const HTTP_STATUS_BY_CODE = {
  DAY_ROLLED: 409,
  CAPSULE_SEALED: 403,
  INVALID_INPUT: 422,
};

// Terminal middleware for unmatched routes.
export function notFound(req, res) {
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: 'Ruta o recurso inexistente.' },
  });
}

// Express error-handling middleware: body-parser quirks, the domain-error map
// plus the generic 500 — always in the unified JSON contract with a trace id
// for the log.
export function errorHandler(err, req, res, _next) {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({
      error: { code: 'INVALID_INPUT', message: 'Cuerpo demasiado grande (límite 64kb).' },
    });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: { code: 'INVALID_INPUT', message: 'JSON inválido en el cuerpo de la petición.' },
    });
  }

  // Safety net for a RAW ZodError (doc 05 §1: zod → 422, never a 500): the
  // routes bridge through parseOrThrow, but a future `.parse()` must still
  // answer inside the contract.
  if (err && err.name === 'ZodError') {
    return res.status(422).json({
      error: {
        code: 'INVALID_INPUT',
        message: err.issues?.[0]?.message ?? 'Cuerpo o parámetros inválidos.',
      },
    });
  }

  // Known domain errors: exact contracted status, no log noise.
  if (err && typeof err.code === 'string' && HTTP_STATUS_BY_CODE[err.code]) {
    return res.status(HTTP_STATUS_BY_CODE[err.code]).json({
      error: { code: err.code, message: err.message },
    });
  }

  const traceId = randomUUID();
  const message = err instanceof Error ? err.message : String(err);
  console.error(
    JSON.stringify({
      event: 'error.unhandled',
      traceId,
      method: req.method,
      url: req.originalUrl,
      message,
      stack: err instanceof Error ? err.stack : undefined,
    }),
  );
  return res.status(500).json({
    error: {
      code: 'INTERNAL',
      message: `Error interno (traza ${traceId}). Revisa los logs del servidor.`,
    },
  });
}