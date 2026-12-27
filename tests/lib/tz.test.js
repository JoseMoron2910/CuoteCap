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

const {
  appToday,
  msUntilNextDay,
  clockFrom,
  addDays,
  isBefore,
  maxDate,
  daysBetweenInclusive,
} = await import('../../src/lib/tz.js');

const T = (iso) => new Date(iso);
const HOUR = 3600 * 1000;

test('medianoche de Madrid: el día rueda a las 23:00Z (invierno, CET)', () => {
  assert.equal(appToday(T('2027-03-17T22:59:59.999Z')), '2027-03-17');
  assert.equal(appToday(T('2027-03-17T23:00:00.000Z')), '2027-03-18');
  assert.equal(appToday(T('2027-03-17T12:00:00.000Z')), '2027-03-17');
});

test('DST primavera (2027-03-28): la frontera sigue siendo la medianoche local', () => {
  // El 28 arranca a las 23:00Z del 27 igual que cualquier día de invierno…
  assert.equal(appToday(T('2027-03-27T22:59:59.999Z')), '2027-03-27');
  assert.equal(appToday(T('2027-03-27T23:00:00.000Z')), '2027-03-28');
  // …y el día rueda otra vez a medianoche LOCAL aunque dure 23 h:
  // 2027-03-28T22:00:00Z ya es el 29 de marzo (CEST, UTC+2).
  assert.equal(appToday(T('2027-03-28T21:59:59.999Z')), '2027-03-28');
  assert.equal(appToday(T('2027-03-28T22:00:00.000Z')), '2027-03-29');
  // La cuenta atrás refleja el día corto: ~23 h exactas. La búsqueda binaria de
  // 24 iteraciones (doc 03 §2) deja ~11 ms máx. de holgura sobre la frontera.
  const spring = msUntilNextDay(T('2027-03-27T23:00:00.000Z'));
  assert.ok(spring >= 23 * HOUR, `demasiado corto: ${spring}`);
  assert.ok(spring <= 23 * HOUR + 11, `demasiado largo: ${spring}`);
  assert.ok(msUntilNextDay(T('2027-03-28T12:00:00.000Z')) > 0);
});

test('DST otoño (2027-10-31): noche de 25 h, medianoche local igualmente', () => {
  // El 31 de octubre empieza a las 22:00Z del 30 (CEST todavía, UTC+2).
  assert.equal(appToday(T('2027-10-30T21:59:59.999Z')), '2027-10-30');
  assert.equal(appToday(T('2027-10-30T22:00:00.000Z')), '2027-10-31');
  // …y termina a las 23:00Z del 31 (ya CET, UTC+1): el día entero dura 25 h.
  assert.equal(appToday(T('2027-10-31T22:59:59.999Z')), '2027-10-31');
  assert.equal(appToday(T('2027-10-31T23:00:00.000Z')), '2027-11-01');
  const autumn = msUntilNextDay(T('2027-10-30T22:00:00.000Z'));
  assert.ok(autumn >= 25 * HOUR, `demasiado corto: ${autumn}`);
  assert.ok(autumn <= 25 * HOUR + 11, `demasiado largo: ${autumn}`);
});

test('año nuevo: 31-dic → 1-ene en la misma frontera de medianoche', () => {
  assert.equal(appToday(T('2027-12-31T22:59:59.999Z')), '2027-12-31');
  assert.equal(appToday(T('2027-12-31T23:00:00.000Z')), '2028-01-01');
});

test('29-feb: 2028-02-29 es un «hoy» válido y ordinario', () => {
  assert.equal(appToday(T('2028-02-28T23:00:00.000Z')), '2028-02-29');
  assert.equal(appToday(T('2028-02-29T12:00:00.000Z')), '2028-02-29');
  assert.equal(appToday(T('2028-02-29T22:59:59.999Z')), '2028-02-29');
  assert.equal(appToday(T('2028-02-29T23:00:00.000Z')), '2028-03-01');
  assert.equal(msUntilNextDay(T('2028-02-29T08:00:00.000Z')) > 0, true);
});


test('fuzz: 1.000 instantes → msUntilNextDay > 0 y cruza la frontera', () => {
  // PRNG determinista (LCG): el fuzz es reproducible en cada ejecución.
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let i = 0; i < 1000; i += 1) {
    const now = new Date(
      Date.UTC(
        2020 + Math.floor(rand() * 20), // 2020..2039: cubre DST reales
        Math.floor(rand() * 12),
        1 + Math.floor(rand() * 28),
        Math.floor(rand() * 24),
        Math.floor(rand() * 60),
        Math.floor(rand() * 60),
        Math.floor(rand() * 1000),
      ),
    );
    const ms = msUntilNextDay(now);
    assert.ok(ms > 0, `ms > 0 para ${now.toISOString()}`);
    assert.notEqual(
      appToday(new Date(now.getTime() + ms)),
      appToday(now),
      `cruza la frontera para ${now.toISOString()}`,
    );
  }
});

test('appToday usa config.appTimezone por defecto (Europe/Madrid del entorno)', () => {
  assert.equal(appToday(T('2027-03-17T22:59:59.999Z')), '2027-03-17');
  assert.equal(appToday(T('2027-03-17T23:00:00.000Z')), '2027-03-18');
  // zona explícita: medianoche de Tokio son las 15:00Z del día anterior
  assert.equal(appToday(T('2027-03-17T14:59:59.999Z'), 'Asia/Tokyo'), '2027-03-17');
  assert.equal(appToday(T('2027-03-17T15:00:00.000Z'), 'Asia/Tokyo'), '2027-03-18');
});

test('clockFrom: Date congela, función viva, omisión lee el reloj', () => {
  const frozen = T('2027-03-17T12:00:00.000Z');
  const frozenClock = clockFrom(frozen);
  assert.equal(frozenClock(), frozen);
  assert.equal(frozenClock(), frozen);

  const live = clockFrom(undefined);
  const first = live();
  assert.ok(first instanceof Date);
  assert.ok(live().getTime() >= first.getTime());

  const scripted = clockFrom(() => frozen);
  assert.equal(scripted(), frozen);
});

test('addDays: calendario puro (bisiestos y cambio de año incluidos)', () => {
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2028-03-01', -1), '2028-02-29');
  assert.equal(addDays('2027-12-31', 1), '2028-01-01');
  assert.equal(addDays('2027-03-17', 0), '2027-03-17');
  assert.equal(addDays('2027-10-31', 1), '2027-11-01');
});

test('isBefore / maxDate / daysBetweenInclusive: orden y aritmética ISO', () => {
  assert.equal(isBefore('2026-12-31', '2027-01-01'), true);
  assert.equal(isBefore('2027-01-01', '2026-12-31'), false);
  assert.equal(isBefore('2027-01-01', '2027-01-01'), false);

  assert.equal(maxDate('2027-01-01', '2026-12-31'), '2027-01-01');
  assert.equal(maxDate('2026-12-31', '2027-01-01'), '2027-01-01');
  assert.equal(maxDate('2027-05-05', '2027-05-05'), '2027-05-05');

  // Ejemplo exacto del doc 03 §5: 1-mar → 17-mar = 17 días transcurridos.
  assert.equal(daysBetweenInclusive('2027-03-01', '2027-03-17'), 17);
  assert.equal(daysBetweenInclusive('2027-01-01', '2027-01-01'), 1);
  assert.equal(daysBetweenInclusive('2026-12-31', '2027-01-01'), 2);
  // 2028 bisiesto: 28-feb → 1-mar pasa por el 29.
  assert.equal(daysBetweenInclusive('2028-02-28', '2028-03-01'), 3);
});