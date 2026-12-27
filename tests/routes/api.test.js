// F5 (prompt-05): supertest battery replicating EVERY row of the data tables
// of doc 05 §3 against buildApp (:memory: db + :memory: sessions; data/ is
// never touched, README). The clock travels ALWAYS through deps.clock — the
// race test drives it with a counter; everything else freezes it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import express from 'express';

// config.js valida el entorno al importarse: fija las variables ANTES de los
// imports dinámicos (mismo patrón que tests/routes/auth.test.js).
process.env.NODE_ENV = 'test';
process.env.BASE_URL = 'http://127.0.0.1:3210';
process.env.APP_TIMEZONE = 'Europe/Madrid';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

const { buildApp } = await import('../../src/app.js');
const { createTestDb } = await import('../../src/db/client.js');
const usersRepo = await import('../../src/db/repos/users.repo.js');
const entriesRepo = await import('../../src/db/repos/entries.repo.js');
const {
  createApiRateLimit,
  createWriteRateLimit,
} = await import('../../src/middleware/rateLimits.js');
const { createSessionMiddleware } = await import('../../src/middleware/session.js');
const { errorHandler, notFound } = await import('../../src/middleware/errorHandler.js');
const { configurePassport } = await import('../../src/routes/auth.routes.js');
const { createApiRouter } = await import('../../src/routes/api.routes.js');
const { config } = await import('../../src/config.js');

const T = (iso) => new Date(iso);

// Día canónico del fixture: martes de verano, CEST → «hoy» 2027-06-15; la
// cápsula 2027 queda sellada y las de 2026/2025 abiertas. El reloj congela
// todo (updatedAt, rachas, % — deterministas); la carrera de medianoche
// monta su propio reloj de contador (prompt-05).
const FROZEN_CLOCK = T('2027-06-15T12:00:00.000Z');

// App aislada (BD :memory: + sesiones :memory:) con el reloj viajando SIEMPRE
// por deps.clock — la vía de wiring de la tarea 3 de prompt-05.
function harness(overrides = {}) {
  const db = createTestDb();
  const app = buildApp({ db, sessionsPath: ':memory:', clock: FROZEN_CLOCK, ...overrides });
  return { app, db };
}

// Sesión dev por el login real de F4: cero fixtures de autenticación nuevos.
async function loginDev(app) {
  const agent = request.agent(app);
  const res = await agent.get('/auth/dev-login');
  assert.equal(res.status, 303);
  return agent;
}

// /auth/dev-login crea (o reusa) la cuenta `dev-local`: su id para sembrar.
const devUserId = (db) =>
  db.prepare("SELECT id FROM users WHERE google_sub = 'dev-local'").get().id;

// Formato único de error (doc 05 §1): { error: { code, message } } exacto.
function assertApiError(res, status, code) {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.deepEqual(Object.keys(res.body), ['error']);
  assert.deepEqual(Object.keys(res.body.error), ['code', 'message']);
  assert.equal(res.body.error.code, code);
  assert.ok(res.body.error.message.length > 0);
}

/**
 * R3 blindada en API (prompt-05: «assert empty de cuerpos»): recorre TODO el
 * JSON y niega cualquier clave "body" — el calendario no puede filtrar el
 * contenido de un día sellado aunque un bug lo intente.
 */
function assertNoBodyProperty(value, path = '$') {
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertNoBodyProperty(item, `${path}[${i}]`));
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      assert.notEqual(key, 'body', `clave prohibida "body" en ${path}`);
      assertNoBodyProperty(child, `${path}.${key}`);
    }
  }
}

test('sin sesión: 401 NOT_AUTHENTICATED exacto en cada endpoint de datos (doc 05 §3)', async () => {
  const { app, db } = harness();
  const pending = [
    request(app).get('/api/today'),
    request(app).put('/api/today').send({ body: 'x' }),
    request(app).delete('/api/today'),
    request(app).get('/api/calendar/2027'),
    request(app).get('/api/capsule/2026'),
    request(app).get('/api/stats'),
    request(app).get('/api/me'),
  ];
  for (const req of pending) {
    assertApiError(await req, 401, 'NOT_AUTHENTICATED');
  }
  // Ruta desconocida bajo /api → 404 del contrato, al mismo nivel de prueba.
  assertApiError(await request(app).get('/api/no-existe'), 404, 'NOT_FOUND');
  db.close();
});

test('GET /api/today vacío → { date: hoy, entry: null }: la fecha la dicta el reloj del servidor', async () => {
  const { app, db } = harness();
  const agent = await loginDev(app);

  const res = await agent.get('/api/today');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { date: '2027-06-15', entry: null });

  db.close();
});

test('GET /api/today JAMÁS habla de otros días: ayer y otro año existen pero sellados (doc 03 §1)', async () => {
  const { app, db } = harness();
  const agent = await loginDev(app);
  const uid = devUserId(db);

  // Filas de otros días sembradas por el repo crudo (la API solo escribe
  // «hoy»): existen en BD, pero «hoy» no las puede ni mencionar.
  entriesRepo.upsertToday(db, uid, '2027-06-14', 'secreto de ayer');
  entriesRepo.upsertToday(db, uid, '2026-12-20', 'secreto de 2026');
  assert.equal(entriesRepo.exists(db, uid, '2027-06-14'), true);

  const plain = await agent.get('/api/today');
  assert.deepEqual(plain.body, { date: '2027-06-15', entry: null });

  // No existe parámetro de fecha por diseño (R4): un ?date= se ignora de plano.
  const withParam = await agent.get('/api/today?date=2027-06-14');
  assert.deepEqual(withParam.body, { date: '2027-06-15', entry: null });

  // La de hoy sí — con el contrato completo del entry (doc 05 §3).
  const put = await agent.put('/api/today').send({ body: 'la de hoy' });
  assert.equal(put.status, 200);
  const got = await agent.get('/api/today');
  assert.deepEqual(Object.keys(got.body.entry), ['body', 'updatedAt', 'editCount']);
  assert.equal(got.body.entry.body, 'la de hoy');
  assert.equal(got.body.entry.updatedAt, '2027-06-15T12:00:00.000Z'); // reloj congelado
  assert.equal(got.body.entry.editCount, 1);

  db.close();
});

test('PUT /api/today válido → 200 { date, entry }, persiste y re-guardar sube editCount', async () => {
  const { app, db } = harness();
  const agent = await loginDev(app);
  const uid = devUserId(db);

  const first = await agent.put('/api/today').send({ body: '  frase del día  ' });
  assert.equal(first.status, 200);
  assert.deepEqual(Object.keys(first.body), ['date', 'entry']);
  assert.equal(first.body.date, '2027-06-15'); // la dicta el servidor, nunca el cliente
  assert.equal(first.body.entry.body, 'frase del día'); // zod trim() antes de guardar
  assert.equal(first.body.entry.editCount, 1);

  // Persiste de verdad: la siguiente lectura la ve idéntica.
  const persisted = await agent.get('/api/today');
  assert.equal(persisted.body.entry.body, 'frase del día');
  assert.equal(entriesRepo.exists(db, uid, '2027-06-15'), true);

  const second = await agent.put('/api/today').send({ body: 'versión 2' });
  assert.equal(second.status, 200);
  assert.equal(second.body.entry.body, 'versión 2');
  assert.equal(second.body.entry.editCount, 2); // upsert: edit_count solo sube
  assert.equal((await agent.get('/api/today')).body.entry.editCount, 2);

  db.close();
});

test('PUT /api/today: el límite exacto pasa; vacío, exceso y CUALQUIER clave extra → 422', async () => {
  const { app, db } = harness();
  const agent = await loginDev(app);
  const max = config.phraseMaxChars;

  const okBound = await agent.put('/api/today').send({ body: 'x'.repeat(max) });
  assert.equal(okBound.status, 200);
  assert.equal(okBound.body.entry.body.length, max);

  const invalids = [
    { body: 'x'.repeat(max + 1) }, // exceso
    { body: '' }, // vacío
    { body: '   ' }, // vacío tras trim
    {}, // falta body
    { body: 'válida, pero…', date: '2020-01-01' }, // ¡R4 ni se puede intentar!
    { body: 'x', hack: true }, // cualquier otra clave extra → .strict()
    { body: 42 }, // tipo equivocado
    ['no', 'es', 'objeto'], // ni siquiera objeto
  ];
  for (const payload of invalids) {
    const res = await agent.put('/api/today').send(payload);
    assertApiError(res, 422, 'INVALID_INPUT');
  }

  // Ninguna petición inválida llegó al dominio: la frase del límite exacto es
  // la única escritura (editCount sigue en 1).
  assert.equal((await agent.get('/api/today')).body.entry.editCount, 1);

  db.close();
});

test('carrera auténtica de medianoche: reloj de contador → 409 DAY_ROLLED y rollback real', async () => {
  // La vía de las carreras (prompt-05 t3): clock de contador inyectado por
  // buildApp. La primera lectura (dentro de BEGIN IMMEDIATE) ve las 23:59:59.5
  // de Madrid del 17 (22:59:59.500Z, CET); la re-verificación en la MISMA
  // transacción ya ve el 00:00:00.1 del día nuevo (23:00:00.100Z) → rollback
  // + 409 (doc 03 §3).
  const readings = [T('2027-03-17T22:59:59.500Z'), T('2027-03-17T23:00:00.100Z')];
  let calls = 0;
  const clock = () => readings[Math.min(calls++, readings.length - 1)];
  const { app, db } = harness({ clock });
  const agent = await loginDev(app); // dev-login NO consume lecturas del reloj
  const uid = devUserId(db);

  const res = await agent.put('/api/today').send({ body: 'casi medianoche' });
  assertApiError(res, 409, 'DAY_ROLLED');

  // Rollback lógico del mecanismo de F3: ni con la fecha vieja ni con la nueva
  // quedó fila — la BD no contiene la escritura.
  assert.equal(entriesRepo.exists(db, uid, '2027-03-17'), false);
  assert.equal(entriesRepo.exists(db, uid, '2027-03-18'), false);

  // El cliente re-pide y encuentra el día NUEVO, vacío: es recuperable.
  const after = await agent.get('/api/today');
  assert.deepEqual(after.body, { date: '2027-03-18', entry: null });

  db.close();
});

test('DELETE /api/today → { deleted: true }; repetir → { deleted: false } (idempotente)', async () => {
  const { app, db } = harness();
  const agent = await loginDev(app);
  const uid = devUserId(db);
  await agent.put('/api/today').send({ body: 'effímera' });

  const del = await agent.delete('/api/today');
  assert.equal(del.status, 200);
  assert.deepEqual(del.body, { deleted: true });
  assert.equal(entriesRepo.exists(db, uid, '2027-06-15'), false);

  const again = await agent.delete('/api/today');
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, { deleted: false });

  db.close();
});

test('GET /api/calendar/2027 → { year, today, registeredOn, completedDays } SIN cuerpos', async () => {
  const { app, db } = harness();
  const agent = await loginDev(app);
  const uid = devUserId(db);

  // registeredOn reproducible (patrón de tests/routes/auth.test.js: el repo
  // de usuarios no retro-data por diseño, doc 04 §5).
  db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run('2027-01-04T00:00:05.000Z', uid);
  entriesRepo.upsertToday(db, uid, '2027-06-14', 'secreto sellado de ayer');
  entriesRepo.upsertToday(db, uid, '2027-03-01', 'secreto sellado de marzo');
  entriesRepo.upsertToday(db, uid, '2027-06-15', 'la de hoy');
  entriesRepo.upsertToday(db, uid, '2026-10-05', 'de otro año: fuera del listado');

  const res = await agent.get('/api/calendar/2027');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    year: 2027, // número, no texto (doc 05 §3)
    today: '2027-06-15',
    registeredOn: '2027-01-04',
    completedDays: ['2027-03-01', '2027-06-14', '2027-06-15'], // asc, solo del año
  });

  // «Assert empty de cuerpos» estructural del prompt-05: recorre el JSON.
  assertNoBodyProperty(res.body);

  db.close();
});

test('GET /api/capsule/:year — activa → 403 sellada; abierta → asc con cuerpos; sin actividad → []', async () => {
  const { app, db } = harness();
  const agent = await loginDev(app);
  const uid = devUserId(db);
  entriesRepo.upsertToday(db, uid, '2027-06-15', 'secreto del año ACTIVO');
  entriesRepo.upsertToday(db, uid, '2026-12-31', 'última de 2026');
  entriesRepo.upsertToday(db, uid, '2026-07-20', 'verano');
  entriesRepo.upsertToday(db, uid, '2026-01-02', 'primera de 2026');

  // Año activo: sellado NI para su dueño, exista o no data (doc 03 §3–§4).
  const sealed = await agent.get('/api/capsule/2027');
  assertApiError(sealed, 403, 'CAPSULE_SEALED');
  assert.equal(JSON.stringify(sealed.body).includes('secreto del año ACTIVO'), false);

  // Año futuro: sellado por definición (doc 03 §4).
  assertApiError(await agent.get('/api/capsule/2030'), 403, 'CAPSULE_SEALED');

  // Año abierto: lectura perpetua, asc, cuerpos incluidos (doc 05 §3).
  const open = await agent.get('/api/capsule/2026');
  assert.equal(open.status, 200);
  assert.deepEqual(Object.keys(open.body), ['year', 'entries']);
  assert.deepEqual(
    open.body.entries.map((e) => e.date),
    ['2026-01-02', '2026-07-20', '2026-12-31'],
  );
  assert.deepEqual(Object.keys(open.body.entries[0]), ['date', 'body', 'editCount', 'updatedAt']);
  assert.equal(open.body.entries[0].body, 'primera de 2026');

  // Año abierto sin actividad: lista vacía, no un error (doc 05 §3).
  const empty = await agent.get('/api/capsule/2025');
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body, { year: 2025, entries: [] });

  db.close();
});

test('año fuera de rango o no numérico → 422 INVALID_INPUT en calendar y capsule', async () => {
  const { app, db } = harness();
  const agent = await loginDev(app);
  const paths = [
    '/api/calendar/1999', // por debajo de 2020
    '/api/calendar/2101', // por encima de 2100
    '/api/calendar/anio', // ni número
    '/api/capsule/1999',
    '/api/capsule/2101',
    '/api/capsule/20x7',
  ];
  for (const path of paths) {
    // 422, no 403: la validación gana siempre al sellado.
    assertApiError(await agent.get(path), 422, 'INVALID_INPUT');
  }
  db.close();
});

test('GET /api/stats → números exactos del fixture, calculados a mano (doc 03 §5)', async () => {
  // Mismo fixture que tests/services/stats.service.test.js (seeds de F2/F3),
  // ahora a través de HTTP: alta el 1-ene-2027, enero completo + 2..10-feb,
  // hoy 2027-02-10.
  const { app, db } = harness({ clock: T('2027-02-10T12:00:00.000Z') });
  const agent = await loginDev(app);
  const uid = devUserId(db);
  db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run('2027-01-01T00:00:05.000Z', uid);
  const january = Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, '0')}`);
  const february = [
    '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05', '2027-02-06',
    '2027-02-07', '2027-02-08', '2027-02-09', '2027-02-10',
  ];
  for (const d of [...january, ...february]) {
    entriesRepo.upsertToday(db, uid, d, `frase del ${d}`);
  }

  const res = await agent.get('/api/stats');
  assert.equal(res.status, 200);
  // A mano: transcurridos 41 (1-ene..10-feb), completados 40 → 97,6 %;
  // racha actual 9 (termina HOY, corta en el hueco del 1-feb); máxima 31.
  assert.deepEqual(res.body, {
    todayCompleted: true,
    streakCurrent: 9,
    streakBest: 31,
    year: { completed: 40, elapsed: 41, percent: 97.6 },
  });

  db.close();
});

test('GET /api/me sigue en contrato (doc 05 §3) y respira el reloj inyectable', async () => {
  const { app, db } = harness();
  const agent = await loginDev(app);
  const uid = devUserId(db);
  db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run('2027-01-04T23:30:00.000Z', uid);

  const me = await agent.get('/api/me');
  assert.equal(me.status, 200);
  assert.deepEqual(Object.keys(me.body).sort(), [
    'maxChars',
    'registeredOn',
    'serverNowUtc',
    'today',
    'user',
  ]);
  assert.equal(me.body.today, '2027-06-15');
  assert.equal(me.body.serverNowUtc, '2027-06-15T12:00:00.000Z'); // del reloj inyectado
  assert.equal(me.body.registeredOn, '2027-01-05'); // 23:30Z del 4-ene = 00:30 del 5-ene Madrid
  assert.equal(me.body.maxChars, config.phraseMaxChars);

  db.close();
});

test('PUT /api/today con Origin ajeno → 403 BAD_ORIGIN; con el de BASE_URL, 200', async () => {
  const { app, db } = harness();
  const agent = await loginDev(app);

  const foreign = await agent
    .put('/api/today')
    .set('Origin', 'https://evil.example')
    .send({ body: 'x' });
  assertApiError(foreign, 403, 'BAD_ORIGIN');

  const own = await agent.put('/api/today').set('Origin', config.baseUrl).send({ body: 'legítima' });
  assert.equal(own.status, 200);

  db.close();
});

test('rate-limit de escritura: el PUT que rebasa el límite diminuto inyectado → 429 + Retry-After', async () => {
  // Wiring con una sola petición extra (prompt-05); lo contractual — 60/5 min
  // por IP+usuario — está cubierto en tests/middleware/rateLimits.test.js.
  const { app, db } = harness({
    writeRateLimit: createWriteRateLimit({ limit: 2, windowMs: 60_000 }),
  });
  const agent = await loginDev(app);

  assert.equal((await agent.put('/api/today').send({ body: 'uno' })).status, 200);
  assert.equal((await agent.put('/api/today').send({ body: 'dos' })).status, 200);

  const limited = await agent.put('/api/today').send({ body: 'tres' });
  assertApiError(limited, 429, 'RATE_LIMITED');
  const retryAfter = Number(limited.headers['retry-after']);
  assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 60);

  // Solo se limitan las ESCRITURAS de /api/today (doc 05 §1): la lectura fluye.
  const read = await agent.get('/api/today');
  assert.equal(read.status, 200);

  db.close();
});

// Dos sesiones REALES exigen dos usuarios reales, pero /auth/dev-login (F4)
// solo autentica una cuenta fija. Este fixture compone el MISMO pipeline de
// buildApp (store de sesiones, passport con la serialización de
// configurePassport, rate-limit general, router de la API con su reloj y su
// limiter de escritura, notFound + errorHandler) añadiendo una ruta que hace
// req.login sobre un usuario sembrado — el mismo req.login que usa el propio
// dev-login. Nada de maquinaria nueva de sesión (prompt-05 t6).
function multiUserApp(db, clock) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));
  app.use(createSessionMiddleware(':memory:'));
  const authenticator = configurePassport(db);
  app.use(authenticator.initialize());
  app.use(authenticator.session());
  app.get('/__login-as/:userId', (req, res, next) => {
    const user = usersRepo.findById(db, Number(req.params.userId));
    if (!user) {
      return next(new Error('fixture: usuario inexistente'));
    }
    return req.login(user, (loginErr) => {
      if (loginErr) {
        return next(loginErr);
      }
      return res.json({ ok: true, id: user.id });
    });
  });
  app.use('/api', createApiRateLimit(), createApiRouter({ db, clock }));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

test('aislamiento entre usuarios (e2e): dos sesiones reales jamás ven datos cruzados', async () => {
  const db = createTestDb();
  const seed = (n) =>
    usersRepo.upsertFromGoogle(db, {
      google_sub: `iso-${n}`,
      email: `${n}@example.test`,
      name: `Usuario ${n}`,
      picture_url: null,
    });
  const userA = seed('a');
  const userB = seed('b');
  for (const u of [userA, userB]) {
    db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run('2027-01-01T00:00:05.000Z', u.id);
  }
  // A es dueño de: hoy, ayer y una 2026. B tiene una sola de 2026.
  entriesRepo.upsertToday(db, userA.id, '2027-06-15', 'SECRETO-DE-A-hoy');
  entriesRepo.upsertToday(db, userA.id, '2027-06-14', 'SECRETO-DE-A-ayer');
  entriesRepo.upsertToday(db, userA.id, '2026-07-20', 'SECRETO-DE-A-2026');
  entriesRepo.upsertToday(db, userB.id, '2026-07-21', 'propia de B');

  const app = multiUserApp(db, FROZEN_CLOCK);
  const agentA = request.agent(app);
  const agentB = request.agent(app);
  assert.equal((await agentA.get(`/__login-as/${userA.id}`)).status, 200);
  assert.equal((await agentB.get(`/__login-as/${userB.id}`)).status, 200);

  // today: B no ve NADA de A; A ve exactamente lo suyo.
  assert.equal((await agentA.get('/api/today')).body.entry.body, 'SECRETO-DE-A-hoy');
  assert.deepEqual((await agentB.get('/api/today')).body, { date: '2027-06-15', entry: null });

  // calendar 2027: los días completados de A no existen para B.
  assert.deepEqual((await agentB.get('/api/calendar/2027')).body.completedDays, []);
  assert.deepEqual((await agentA.get('/api/calendar/2027')).body.completedDays, [
    '2027-06-14',
    '2027-06-15',
  ]);

  // cápsula 2026 (abierta): B lee la suya; ningún SECRETO-DE-A se cuela.
  const capsuleB = await agentB.get('/api/capsule/2026');
  assert.deepEqual(
    capsuleB.body.entries.map((e) => e.body),
    ['propia de B'],
  );
  assert.equal(JSON.stringify(capsuleB.body).includes('SECRETO-DE-A'), false);

  // Las escrituras también están aisladas: PUT/DELETE de B jamás tocan a A.
  await agentB.put('/api/today').send({ body: 'primer día de B' });
  assert.equal((await agentA.get('/api/today')).body.entry.body, 'SECRETO-DE-A-hoy');
  assert.equal((await agentB.get('/api/today')).body.entry.body, 'primer día de B');
  assert.deepEqual((await agentB.delete('/api/today')).body, { deleted: true });
  assert.equal((await agentA.get('/api/today')).body.entry.body, 'SECRETO-DE-A-hoy');
  assert.equal(entriesRepo.exists(db, userA.id, '2027-06-15'), true);

  // stats por usuario coherentes con el fixture (mismo cálculo a mano que
  // stats.service.test): ini=2027-01-01 → transcurridos 166; A completó 2 →
  // 1,2 %; B, tras borrar su única frase de hoy, cero de todo.
  assert.deepEqual((await agentA.get('/api/stats')).body, {
    todayCompleted: true,
    streakCurrent: 2,
    streakBest: 2,
    year: { completed: 2, elapsed: 166, percent: 1.2 },
  });
  assert.deepEqual((await agentB.get('/api/stats')).body, {
    todayCompleted: false,
    streakCurrent: 0,
    streakBest: 0,
    year: { completed: 0, elapsed: 166, percent: 0 },
  });

  db.close();
});