// F6 (prompt-06): contratos de los módulos ESM del navegador (public/). La
// pieza crítica es la PARIDAD EXACTA entre calendar.js (cliente) y
// src/lib/tz.js (servidor): el temporizador de frontera del rollover en vivo
// se fía de esa réplica, así que cualquier divergencia rompería el sellado
// visible de medianoche. Los formateadores es-ES de ui.js se comprueban con
// literales. Sin DOM: aquí solo viven funciones puras.

import { test } from 'node:test';
import assert from 'node:assert/strict';

// config.js valida el entorno al importarse (tz.js lo arrastra): fijar las
// variables ANTES de los imports dinámicos (patrón de tests/routes/api.test.js).
process.env.NODE_ENV = 'test';
process.env.BASE_URL = 'http://127.0.0.1:3210';
process.env.APP_TIMEZONE = 'Europe/Madrid';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

const client = await import('../../public/calendar.js');
const server = await import('../../src/lib/tz.js');
const ui = await import('../../public/ui.js');

test('paridad EXACTA cliente↔servidor: appToday y la búsqueda binaria de frontera', () => {
  // Instantes delicados: invierno/verano, ambas noches de DST de 2027 en
  // Madrid, el cambio de año y zonas con offsets extremos.
  const instants = [
    '2027-03-17T22:35:11.040Z', // CET: quedan ~25 min para la medianoche
    '2027-06-15T09:00:00.000Z', // CEST: verano
    '2027-03-28T00:30:00.000Z', // noche del salto de primavera (CET→CEST)
    '2027-10-31T00:30:35.000Z', // noche del salto de otoño (CEST→CET)
    '2026-12-31T23:59:59.500Z', // frontera de año
    '2027-01-01T00:00:00.100Z',
    '2027-08-04T13:45:00.000Z',
  ];
  const zones = ['Europe/Madrid', 'Pacific/Auckland', 'America/New_York', 'Europe/Athens', 'UTC'];
  for (const iso of instants) {
    for (const zone of zones) {
      const now = new Date(iso);
      assert.equal(client.appToday(now, zone), server.appToday(now, zone), `${iso} ${zone}`);
      assert.equal(
        client.msUntilNextDay(now, zone),
        server.msUntilNextDay(now, zone),
        `frontera divergente en ${iso} ${zone}`,
      );
    }
  }
});

test('la cuenta atrás de medianoche cae en el milisegundo esperado (±6 ms de la búsqueda)', () => {
  // 17-03-2027 22:35:11.040Z (CET): la medianoche de Madrid es las 23:00:00Z
  // → faltan exactamente 1 488 960 ms.
  const ms = client.msUntilNextDay(new Date('2027-03-17T22:35:11.040Z'));
  assert.ok(Math.abs(ms - 1488960) < 10, `esperado ~1488960 ms, salió ${ms}`);
  assert.ok(ms > 0);
  assert.ok(ms < 50 * 3600 * 1000);
});

test('dayState: la tabla completa del doc 06 §4 con el orden correcto', () => {
  const ctx = {
    today: '2027-03-17',
    registeredOn: '2027-01-04',
    completedDays: new Set(['2027-03-16', '2027-03-17', '2027-01-05', '2026-12-20']),
  };
  const cases = [
    ['2027-03-17', 'today-done'], // hoy completado
    ['2027-03-11', 'gap'], // pasado vacío (hueco)
    ['2027-03-16', 'sealed'], // pasado sellado
    ['2027-03-18', 'future'], // futuro
    ['2027-01-03', 'preregistro'], // antes del alta
    ['2026-12-20', 'sealed'], // completado ANTES del alta (seed de dev): sellado
  ];
  for (const [iso, expected] of cases) {
    assert.equal(client.dayState(iso, ctx), expected, iso);
  }
});

test('monthCells: alineación lunes→domingo y días de cada mes (es-ES)', () => {
  // Marzo 2027 empieza en LUNES → sin blancos; 31 días.
  const march = client.monthCells(2027, 2);
  assert.equal(march[0], '2027-03-01');
  assert.equal(march.length, 31);
  assert.equal(march.at(-1), '2027-03-31');
  // Mayo 2027 empieza en SÁBADO → 5 blancos (L-V) y 31 días.
  const may = client.monthCells(2027, 4);
  assert.equal(may.filter((c) => c === null).length, 5);
  assert.equal(may[5], '2027-05-01');
  assert.equal(may.length, 36);
});

test('formateadores es-ES: fecha larga, mes, fecha de cápsula', () => {
  assert.equal(client.longDateEs('2027-03-17'), 'Miércoles, 17 de marzo de 2027');
  assert.equal(client.monthLabelEs(2027, 2), 'Marzo 2027');
  assert.equal(client.monthLabelEs(2026, 0), 'Enero 2026');
  assert.equal(client.capsuleDateEs('2026-07-20'), '20 de julio de 2026');
});

test('openCapsuleYears y el banner 「abierta 🎉」', () => {
  assert.deepEqual(client.openCapsuleYears('2024-05-01', '2026-12-27'), [2024, 2025]);
  assert.deepEqual(client.openCapsuleYears('2026-12-20', '2026-12-27'), []);
  assert.deepEqual(client.openCapsuleYears('2020-01-01', '2027-01-01'), [
    2020, 2021, 2022, 2023, 2024, 2025, 2026,
  ]);
  assert.equal(client.capsuleOpenedWithin24h(2026, '2027-01-01'), true); // día de apertura
  assert.equal(client.capsuleOpenedWithin24h(2026, '2026-12-31'), false);
  assert.equal(client.capsuleOpenedWithin24h(2025, '2026-01-01'), true);
});

test('denominador y racha de la cápsula (doc 03 §5 trasladado al cliente)', () => {
  // Alta a mitad de año: del 15-jun al 31-dic inclusive → 200 días.
  assert.equal(client.eligibleYearDays(2026, '2026-06-15'), 200);
  assert.equal(client.eligibleYearDays(2026, '2025-02-01'), 365);
  // Alta POSTERIOR al año (solo BD de pruebas): longitud completa.
  assert.equal(client.capsuleYearDays(2026, '2027-12-27'), 365);
  // Alta al final del propio año: solo cuentan los días desde el alta (5).
  assert.equal(client.capsuleYearDays(2027, '2027-12-27'), 5);
  // Racha máxima: tres seguidos en enero pese a las fechas desordenadas.
  assert.equal(
    client.longestStreak(['2026-02-01', '2026-01-01', '2026-01-03', '2026-01-05', '2026-01-04']),
    3,
  );
  assert.equal(client.longestStreak([]), 0);
});

test('formatTimeEs (Europe/Madrid con sus DST) y formatPercentEs es-ES', () => {
  assert.equal(ui.formatTimeEs('2027-03-17T14:02:00.000Z'), '15:02'); // CET (UTC+1)
  assert.equal(ui.formatTimeEs('2027-06-15T14:02:00.000Z'), '16:02'); // CEST (UTC+2)
  const percent = ui.formatPercentEs(76.7);
  assert.ok(percent.startsWith('76,7'), `esperaba 76,7…, salió ${percent}`);
  assert.ok(percent.includes('%'));
});