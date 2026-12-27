import { test } from 'node:test';
import assert from 'node:assert/strict';

// config.js valida el entorno al importarse: fija las variables ANTES de los
// imports dinámicos (mismo patrón que tests/healthz.test.js).
process.env.NODE_ENV = 'test';
process.env.BASE_URL = 'http://127.0.0.1:3210';
process.env.APP_TIMEZONE = 'Europe/Madrid';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

const { config } = await import('../../src/config.js');
const {
  SESSION_MAX_AGE_MS,
  createSessionMiddleware,
  sessionOptions,
  sqliteStoreOptions,
} = await import('../../src/middleware/session.js');

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

test('sessionOptions: cookie cuotecap_sid con los flags exactos del contrato (doc 05 §1)', () => {
  const options = sessionOptions({ baseUrl: 'https://cuotecap.example.com' });
  assert.equal(options.name, 'cuotecap_sid');
  assert.equal(options.resave, false);
  assert.equal(options.saveUninitialized, false);
  assert.equal(options.rolling, true); // maxAge 30 días DESLIZANTE
  assert.equal(options.cookie.path, '/');
  assert.equal(options.cookie.httpOnly, true);
  assert.equal(options.cookie.sameSite, 'lax');
  assert.equal(options.cookie.secure, true); // baseUrl https → Secure
  assert.equal(options.cookie.maxAge, THIRTY_DAYS_MS);
});

test('sessionOptions: Secure solo si BASE_URL es https (desarrollo http → sin Secure)', () => {
  assert.equal(sessionOptions({ baseUrl: 'http://127.0.0.1:3210' }).cookie.secure, false);
  assert.equal(sessionOptions({ baseUrl: 'http://localhost:3210' }).cookie.secure, false);
});

test('sessionOptions: por defecto toma el secret y baseUrl de config', () => {
  const options = sessionOptions({ store: 'store-de-prueba' });
  assert.equal(options.secret, config.sessionSecret);
  assert.equal(options.cookie.secure, false); // BASE_URL http:// en tests
  assert.equal(options.store, 'store-de-prueba');
});

test('sqliteStoreOptions: reconstruye el fichero exacto data/sessions.sqlite (doc 04 §1)', () => {
  const { dir, db } = sqliteStoreOptions(config.sessionsPath);
  assert.equal(db, 'sessions.sqlite');
  assert.equal(`${dir}/${db}`, config.sessionsPath.replaceAll('\\', '/'));
  assert.ok(dir.replaceAll('\\', '/').endsWith('/data'));

  const memory = sqliteStoreOptions(':memory:');
  assert.equal(memory.dir, '');
  assert.equal(memory.db, ':memory:');
});

test('createSessionMiddleware: devuelve un middleware listo para Express', () => {
  const middleware = createSessionMiddleware(':memory:');
  assert.equal(typeof middleware, 'function');
  assert.equal(SESSION_MAX_AGE_MS, THIRTY_DAYS_MS);
});