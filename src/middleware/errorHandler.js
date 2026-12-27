import { randomUUID } from 'node:crypto';

// Unified JSON error contract (doc 05 §1): { "error": { "code", "message" } }.

// Terminal middleware for unmatched routes.
export function notFound(req, res) {
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: 'Ruta o recurso inexistente.' },
  });
}

// Express error-handling middleware: body-parser quirks plus the generic 500,
// always in the unified JSON contract with a trace id for the log.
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
