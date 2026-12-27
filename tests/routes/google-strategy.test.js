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

const { createTestDb } = await import('../../src/db/client.js');
const { findById } = await import('../../src/db/repos/users.repo.js');
const { config } = await import('../../src/config.js');
const { createGoogleStrategy, googleVerify, mapGoogleProfile } = await import(
  '../../src/routes/auth.routes.js'
);

// Perfil con la forma normalizada que produce passport-google-oauth20 con los
// scopes openid/email/profile: subject estable, emails, fotos y _json OpenID.
const GOOGLE_PROFILE = {
  provider: 'google',
  id: 'google-sub-abc-123',
  displayName: 'Jose',
  emails: [{ value: 'jose@example.com', verified: true }],
  photos: [{ value: 'https://lh3.googleusercontent.com/a/foto.png' }],
  _json: { sub: 'google-sub-abc-123', name: 'Jose', email: 'jose@example.com' },
};

test('mapGoogleProfile: perfil passport → forma de users.repo (doc 04 §5)', () => {
  assert.deepEqual(mapGoogleProfile(GOOGLE_PROFILE), {
    google_sub: 'google-sub-abc-123', // el subject estable, nunca el email
    email: 'jose@example.com',
    name: 'Jose',
    picture_url: 'https://lh3.googleusercontent.com/a/foto.png',
  });
});

test('mapGoogleProfile: sin fotos ni emails visibles cae en fallbacks suaves', () => {
  const minimal = { id: 'sub-2', _json: { email: 'minimal@example.com', name: 'Mini' } };
  assert.deepEqual(mapGoogleProfile(minimal), {
    google_sub: 'sub-2',
    email: 'minimal@example.com',
    name: 'Mini',
    picture_url: null,
  });
});

test('googleVerify con perfil fake → done(null, usuario) creado y actualizado al reentrar', async () => {
  const db = createTestDb();
  const call = (profile) =>
    new Promise((resolve) => {
      googleVerify(db)('access-token', 'refresh-token', profile, (...args) => resolve(args));
    });

  const [firstErr, first] = await call(GOOGLE_PROFILE);
  assert.equal(firstErr, null);
  assert.equal(first.google_sub, GOOGLE_PROFILE.id);
  assert.equal(findById(db, first.id).email, 'jose@example.com');

  // Re-login con displayName nuevo: misma fila, perfil refrescado (upsertFromGoogle
  // está probado en F2; aquí se cubre el cableado del verify).
  const [secondErr, second] = await call({ ...GOOGLE_PROFILE, displayName: 'Jose 2' });
  assert.equal(secondErr, null);
  assert.equal(second.id, first.id);
  assert.equal(second.name, 'Jose 2');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  db.close();
});

test('estrategia Google: credenciales de config, callback bajo BASE_URL y state de sesión', () => {
  const strategy = createGoogleStrategy(createTestDb());
  assert.equal(strategy.name, 'google');
  // Internos de passport-oauth2 verificados a propósito como wiring (prompt-04).
  assert.equal(strategy._callbackURL, `${config.baseUrl}/auth/google/callback`);
  assert.equal(strategy._oauth2._clientId, config.googleClientId);
  assert.equal(strategy._oauth2._clientSecret, config.googleClientSecret);
  // state: true → NonceStore respaldado por sesión (doc 05 §2 "state automático");
  // sin esa opción passport-oauth2 NO genera state (NullStore).
  assert.equal(typeof strategy._stateStore.store, 'function');
  assert.equal(typeof strategy._stateStore.verify, 'function');
});