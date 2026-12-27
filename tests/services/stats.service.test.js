import { test } from 'node:test';
import assert from 'node:assert/strict';

// config.js validates the environment at import time (doc 02 §5): set the
// required variables BEFORE the dynamic imports (same pattern as the db tests).
process.env.NODE_ENV = 'test';
process.env.BASE_URL = 'http://127.0.0.1:3210';
process.env.APP_TIMEZONE = 'Europe/Madrid';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

const { createTestDb } = await import('../../src/db/client.js');
const { upsertFromGoogle } = await import('../../src/db/repos/users.repo.js');
const entriesRepo = await import('../../src/db/repos/entries.repo.js');
const { getStats } = await import('../../src/services/stats.service.js');

const T = (iso) => new Date(iso);

let userSeq = 0;

/**
 * Seeds one user whose registeredOn (doc 03 §1: Madrid date of created_at)
 * is controlled, plus entries on the given ISO dates.
 */
function seedFixture(db, { createdIso, dates }) {
  const user = upsertFromGoogle(db, {
    google_sub: `sub-${++userSeq}`,
    email: `stats${userSeq}@example.test`,
    name: `Stats ${userSeq}`,
    picture_url: null,
  });
  db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(createdIso, user.id);
  for (const d of dates) {
    entriesRepo.upsertToday(db, user.id, d, `frase del ${d}`);
  }
  return user;
}

function allJan2027() {
  return Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, '0')}`);
}

test('enero completo + hueco el 1-feb + 2..10-feb: rachas y % calculados a mano', () => {
  const db = createTestDb();
  const user = seedFixture(db, {
    createdIso: '2027-01-01T00:00:05.000Z', // Madrid sigue siendo 1-ene
    dates: [...allJan2027(), ...['2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05',
      '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-02-10']],
  });
  const now = T('2027-02-10T12:00:00.000Z'); // mediodía Madrid del 10-feb-2027

  // A mano (doc 03 §5): ini=2027-01-01, fin=hoy=2027-02-10 → transcurridos 41.
  // Completados: 31 (enero) + 9 (2..10 feb) = 40 → 40/41 = 97,56 → 97,6 %.
  // Racha actual termina HOY (10-feb completado) y corta en el hueco del 1-feb: 9.
  // Racha máxima: los 31 días de enero.
  assert.deepEqual(getStats(db, user.id, now), {
    todayCompleted: true,
    streakCurrent: 9,
    streakBest: 31,
    year: { completed: 40, elapsed: 41, percent: 97.6 },
  });
  db.close();
});

test('alta a mitad de año (15-mar): los días 1–14 no cuentan ni hunden el %', () => {
  const db = createTestDb();
  const pre = Array.from({ length: 14 }, (_, i) => `2027-03-${String(i + 1).padStart(2, '0')}`);
  const user = seedFixture(db, {
    createdIso: '2027-03-15T09:30:00.000Z', // Madrid: 10:30 del 15-mar
    dates: [...pre, '2027-03-15', '2027-03-16', '2027-03-17'],
  });
  const now = T('2027-03-20T10:00:00.000Z'); // Madrid: 11:00 del 20-mar

  // ini = max(2027-01-01, 2027-03-15) = 2027-03-15 → transcurridos 6 (15..20).
  // Los 14 días pre-registro son NEUTROS: ni completados, ni huecos (R4).
  // Completados 3, hoy sin frase → racha actual termina AYER (19-mar): vacía.
  const stats = getStats(db, user.id, now);
  assert.equal(stats.year.elapsed, 6);
  assert.equal(stats.year.completed, 3); // sin los 14 pre-registro (17 sería sin filtro)
  assert.equal(stats.year.percent, 50); // 3/6, no el 85% que ahogaría el dato
  assert.equal(stats.todayCompleted, false);
  assert.equal(stats.streakCurrent, 0); // el 19-mar no está completado
  assert.equal(stats.streakBest, 3); // 15..17-mar, sin fugarse al pre-registro
  db.close();
});

test('hoy sin frase → racha actual termina AYER; hoy con frase → termina HOY', () => {
  const db = createTestDb();
  const now = T('2027-06-20T12:00:00.000Z');
  const sinHoya = seedFixture(db, {
    createdIso: '2027-01-01T00:00:05.000Z',
    dates: ['2027-06-18', '2027-06-19'],
  });
  const conHoya = seedFixture(db, {
    createdIso: '2027-01-01T00:00:05.000Z',
    dates: ['2027-06-18', '2027-06-19', '2027-06-20'],
  });

  const a = getStats(db, sinHoya.id, now);
  assert.equal(a.todayCompleted, false);
  assert.equal(a.streakCurrent, 2); // 18+19: termina ayer
  assert.equal(a.streakBest, 2);

  const b = getStats(db, conHoya.id, now);
  assert.equal(b.todayCompleted, true);
  assert.equal(b.streakCurrent, 3); // 18+19+20: termina hoy
  assert.equal(b.streakBest, 3);
  db.close();
});

test('la racha máxima NO se fuga del año activo (ni atrás ni adelante)', () => {
  const db = createTestDb();
  const user = seedFixture(db, {
    createdIso: '2026-12-30T08:00:00.000Z', // alta en el año anterior
    dates: ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-12-25'],
  });

  // Con «hoy» en 2027, los dos días de 2026 son de la cápsula anterior y la
  // fila futura de dic-2027 no existe aún: solo cuentan 1 y 2 de enero.
  assert.deepEqual(getStats(db, user.id, T('2027-01-03T12:00:00.000Z')), {
    todayCompleted: false, // 3-ene sin frase → racha termina el 2-ene
    streakCurrent: 2,
    streakBest: 2, // NO 4: diciembre de 2026 es otro año
    year: { completed: 2, elapsed: 3, percent: 66.7 }, // ini=2027-01-01 (el registro era 2026)
  });

  // Con «hoy» aún en 2026, el año activo es 2026 y las filas de 2027 no
  // existen: ini=2026-12-30 (registeredOn) y días transcurridos = 2.
  assert.deepEqual(getStats(db, user.id, T('2026-12-31T12:00:00.000Z')), {
    todayCompleted: true,
    streakCurrent: 2,
    streakBest: 2,
    year: { completed: 2, elapsed: 2, percent: 100 },
  });
  db.close();
});

test('rachas cortan en el hueco Y en ini; el 29-feb es un día normal', () => {
  const db = createTestDb();
  const user = seedFixture(db, {
    createdIso: '2027-05-10T07:00:00.000Z',
    dates: [
      '2027-05-08',
      '2027-05-09', // pre-registro: neutros
      '2027-05-10',
      '2027-05-11',
      '2027-05-12',
      '2027-05-13',
      // hueco el 14
      '2027-05-15',
    ],
  });
  const now = T('2027-05-16T12:00:00.000Z');

  // ini=10-may; transcurridos 7 (10..16); completados 5 → 71,4%.
  // Racha actual: hoy sin frase → termina ayer (15) y corta en el hueco: 1.
  // Racha máxima: 10..13-may = 4 (el 8 y 9 pre-registro no la estiran).
  assert.deepEqual(getStats(db, user.id, now), {
    todayCompleted: false,
    streakCurrent: 1,
    streakBest: 4,
    year: { completed: 5, elapsed: 7, percent: 71.4 },
  });

  // 2028 bisiesto: el run 28-feb→1-mar encadena el 29-feb sin huecos.
  const leaper = seedFixture(db, {
    createdIso: '2028-02-28T08:00:00.000Z',
    dates: ['2028-02-28', '2028-02-29', '2028-03-01'],
  });
  assert.deepEqual(getStats(db, leaper.id, T('2028-03-01T12:00:00.000Z')), {
    todayCompleted: true,
    streakCurrent: 3,
    streakBest: 3,
    // ini=2028-02-28 → transcurridos 3 (28, 29 y 1-mar: el 29 existe) → 100%.
    year: { completed: 3, elapsed: 3, percent: 100 },
  });
  db.close();
});

test('usuario recién registrado hoy: ceros limpios con elapsed=1', () => {
  const db = createTestDb();
  const user = seedFixture(db, { createdIso: '2027-08-21T10:00:00.000Z', dates: [] });
  assert.deepEqual(getStats(db, user.id, T('2027-08-21T18:00:00.000Z')), {
    todayCompleted: false,
    streakCurrent: 0,
    streakBest: 0,
    year: { completed: 0, elapsed: 1, percent: 0 },
  });
  db.close();
});

test('usuario inexistente o no nacido aún: todo cero (defensivo, inalcanzable tras requireAuth)', () => {
  const db = createTestDb();
  const real = seedFixture(db, { createdIso: '2027-01-05T08:00:00.000Z', dates: ['2027-01-05'] });
  assert.deepEqual(getStats(db, 999999, T('2027-06-01T12:00:00.000Z')), {
    todayCompleted: false,
    streakCurrent: 0,
    streakBest: 0,
    year: { completed: 0, elapsed: 0, percent: 0 },
  });
  // ahora ANTERIOR al alta: aún no había usuario que registrara nada
  assert.deepEqual(getStats(db, real.id, T('2026-06-01T12:00:00.000Z')).year, {
    completed: 0,
    elapsed: 0,
    percent: 0,
  });
  db.close();
});