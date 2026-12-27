import { test } from 'node:test';
import assert from 'node:assert/strict';

// config.js valida el entorno al importarse: fija las variables ANTES de los
// imports dinámicos (mismo patrón que el resto de tests).
process.env.NODE_ENV = 'test';
process.env.BASE_URL = 'http://127.0.0.1:3210';
process.env.APP_TIMEZONE = 'Europe/Madrid';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

const { errorHandler, notFound } = await import('../../src/middleware/errorHandler.js');
const { DayRolledError, InvalidInputError, SealedError } = await import('../../src/lib/errors.js');
const { z } = await import('zod');

// Invoca un middleware de error (4 args, firma de Express) con mocks mínimos
// de req/res: aquí no hace falta HTTP.
function run(middleware, err = undefined) {
  return new Promise((resolve) => {
    const res = mockRes(resolve);
    middleware(err, { method: 'GET', originalUrl: '/test' }, res, () => {});
  });
}

// Invoca un middleware plano (2 args) como el notFound.
function runPlain(middleware) {
  return new Promise((resolve) => {
    middleware({ method: 'GET', originalUrl: '/test' }, mockRes(resolve));
  });
}

function mockRes(resolve) {
  return {
    statusCode: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      resolve({ statusCode: this.statusCode, body: payload });
    },
  };
}

test('DayRolledError → 409 DAY_ROLLED: mapa dominio→HTTP listo (prompt-04 t7)', async () => {
  const { statusCode, body } = await run(errorHandler, new DayRolledError('2027-03-17'));
  assert.equal(statusCode, 409);
  assert.equal(body.error.code, 'DAY_ROLLED');
  assert.equal(body.error.message, 'El día ya cambió; guarda de nuevo en el día actual.');
});

test('SealedError → 403 CAPSULE_SEALED', async () => {
  const { statusCode, body } = await run(errorHandler, new SealedError(2027));
  assert.equal(statusCode, 403);
  assert.equal(body.error.code, 'CAPSULE_SEALED');
  assert.equal(body.error.message, 'La cápsula de ese año aún está sellada.');
});

test('error desconocido → 500 INTERNAL con id de traza', async () => {
  const { statusCode, body } = await run(errorHandler, new Error('boom inesperado'));
  assert.equal(statusCode, 500);
  assert.equal(body.error.code, 'INTERNAL');
  assert.match(body.error.message, /traza/);
});

test('notFound → 404 NOT_FOUND del contrato', async () => {
  const { statusCode, body } = await runPlain(notFound);
  assert.equal(statusCode, 404);
  assert.equal(body.error.code, 'NOT_FOUND');
});

test('InvalidInputError → 422 INVALID_INPUT (mapa dominio→HTTP, prompt-05 t4)', async () => {
  const { statusCode, body } = await run(
    errorHandler,
    new InvalidInputError('La frase supera el máximo de 500 caracteres.'),
  );
  assert.equal(statusCode, 422);
  assert.equal(body.error.code, 'INVALID_INPUT');
  assert.equal(body.error.message, 'La frase supera el máximo de 500 caracteres.');
});

test('ZodError crudo (fuga sin parseOrThrow) también cae en 422: jamás un 500', async () => {
  const parsed = z.string().safeParse(42); // falla seguro
  const { statusCode, body } = await run(errorHandler, parsed.error);
  assert.equal(statusCode, 422);
  assert.equal(body.error.code, 'INVALID_INPUT');
  assert.ok(body.error.message.length > 0);
});