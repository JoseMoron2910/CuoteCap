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
const capsule = await import('../../src/services/capsule.service.js');
const { DayRolledError, SealedError } = await import('../../src/lib/errors.js');
const { appToday } = await import('../../src/lib/tz.js');

const T = (iso) => new Date(iso);

function seedUser(db, n) {
  return upsertFromGoogle(db, {
    google_sub: `sub-${n}`,
    email: `user${n}@example.test`,
    name: `User ${n}`,
    picture_url: null,
  });
}

function freshDb() {
  const db = createTestDb();
  return { db, userA: seedUser(db, 1), userB: seedUser(db, 2) };
}

test('getToday: hoy sin frase → { date, entry: null } (legible siempre)', () => {
  const { db, userA } = freshDb();
  const result = capsule.getToday(db, userA.id, T('2027-03-17T12:00:00.000Z'));
  assert.deepEqual(result, { date: '2027-03-17', entry: null });
  db.close();
});

test('getToday: con frase de hoy devuelve { date, entry:{body,updatedAt,editCount} }', () => {
  const { db, userA } = freshDb();
  const row = entriesRepo.upsertToday(db, userA.id, '2027-03-17', 'Mi frase de hoy');
  const result = capsule.getToday(db, userA.id, T('2027-03-17T15:00:00.000Z'));
  assert.equal(result.date, '2027-03-17');
  assert.deepEqual(result.entry, {
    body: 'Mi frase de hoy',
    updatedAt: row.updated_at,
    editCount: 1,
  });
  db.close();
});

test('getToday: la entrada de AYER no es la de hoy (otro entry_date)', () => {
  const { db, userA } = freshDb();
  entriesRepo.upsertToday(db, userA.id, '2027-03-16', 'frase de ayer');
  const result = capsule.getToday(db, userA.id, T('2027-03-17T12:00:00.000Z'));
  assert.deepEqual(result, { date: '2027-03-17', entry: null });
  // la fila sigue existiendo, pero sellada: no sale por «hoy» (doc 03 §1)
  assert.equal(entriesRepo.exists(db, userA.id, '2027-03-16'), true);
  db.close();
});

test('capsuleState: sealed para el año activo y futuros, open para pasados', () => {
  const { db } = freshDb();
  const now = T('2027-06-15T12:00:00.000Z'); // verano: CEST, mediodía Madrid
  assert.equal(capsule.capsuleState(2025, now), 'open');
  assert.equal(capsule.capsuleState(2026, now), 'open');
  assert.equal(capsule.capsuleState(2027, now), 'sealed'); // año activo
  assert.equal(capsule.capsuleState(2028, now), 'sealed'); // futuro
  db.close();
});

test('listCapsule (año abierto): entradas asc con body/editCount/updatedAt, aisladas por usuario', () => {
  const { db, userA, userB } = freshDb();
  const now = T('2027-06-15T12:00:00.000Z');
  entriesRepo.upsertToday(db, userA.id, '2026-07-20', 'verano');
  entriesRepo.upsertToday(db, userA.id, '2026-01-02', 'primera del año');
  entriesRepo.upsertToday(db, userA.id, '2026-12-31', 'última del año');
  entriesRepo.upsertToday(db, userB.id, '2026-01-01', 'solo de B');

  const result = capsule.listCapsule(db, userA.id, 2026, now);
  assert.equal(result.year, 2026);
  assert.deepEqual(
    result.entries.map((e) => e.date),
    ['2026-01-02', '2026-07-20', '2026-12-31'], // orden asc
  );
  assert.deepEqual(Object.keys(result.entries[0]), ['date', 'body', 'editCount', 'updatedAt']);
  assert.equal(result.entries[0].body, 'primera del año');
  assert.equal(result.entries[0].editCount, 1);

  const empty = capsule.listCapsule(db, userB.id, 2025, now); // año abierto sin actividad
  assert.deepEqual(empty, { year: 2025, entries: [] });
  db.close();
});

test('listCapsule JAMÁS devuelve cuerpos sellados: año activo con datos → SealedError', () => {
  const { db, userA } = freshDb();
  const now = T('2027-06-15T12:00:00.000Z');
  entriesRepo.upsertToday(db, userA.id, '2027-02-10', '-secreto del año activo-');
  entriesRepo.upsertToday(db, userA.id, '2027-05-01', 'otra frase sellada');

  // assert.throws NO devuelve el error (Node 22): se valida con un callback.
  assert.throws(
    () => capsule.listCapsule(db, userA.id, 2027, now),
    (err) => {
      assert.ok(err instanceof SealedError);
      assert.equal(err.name, 'SealedError');
      assert.equal(err.code, 'CAPSULE_SEALED'); // doc 05 §1
      return true;
    },
  );

  // años futuros, sellados por definición (doc 03 §4)
  assert.throws(() => capsule.listCapsule(db, userA.id, 2030, now), SealedError);
  db.close();
});

test('apertura en año nuevo: el 1-ene madrileño la cápsula del año anterior se lee', () => {
  const { db, userA } = freshDb();
  entriesRepo.upsertToday(db, userA.id, '2027-12-31', 'cierre del 2027');
  entriesRepo.upsertToday(db, userA.id, '2027-01-01', 'apertura del 2027');

  const before = capsule.capsuleState(2027, T('2027-12-31T22:59:59.999Z'));
  assert.equal(before, 'sealed');
  const result = capsule.listCapsule(db, userA.id, 2027, T('2028-01-01T00:30:00.000Z'));
  assert.deepEqual(
    result.entries.map((e) => e.date),
    ['2027-01-01', '2027-12-31'],
  );
  db.close();
});

test('listCapsule solo abre cápsulas: el intento justo tras medianoche local abre 2027', () => {
  const { db, userA } = freshDb();
  entriesRepo.upsertToday(db, userA.id, '2027-03-17', 'será legible en 2028');
  // 23:59:59.999Z del 31-dic-27 sigue siendo 31-dic en Madrid → 2027 sealed.
  assert.equal(capsule.capsuleState(2027, T('2027-12-31T22:59:59.999Z')), 'sealed');
  // A la medianoche Madrid (23:00:00.000Z) 2027 < año activo (2028) → open.
  const result = capsule.listCapsule(db, userA.id, 2027, T('2027-12-31T23:00:00.000Z'));
  assert.deepEqual(result.entries.map((e) => e.date), ['2027-03-17']);
  db.close();
});

test('capsuleState en año nuevo: 2027 pasa de sealed a open con la medianoche', () => {
  const { db } = freshDb();
  assert.equal(capsule.capsuleState(2027, T('2027-12-31T22:59:59.999Z')), 'sealed');
  assert.equal(capsule.capsuleState(2027, T('2027-12-31T23:00:00.000Z')), 'open');
  assert.equal(capsule.capsuleState(2028, T('2027-12-31T23:00:00.000Z')), 'sealed');
  db.close();
});

test('upsertToday: crea con edit_count 1 y re-editar dentro de hoy incrementa', () => {
  const { db, userA } = freshDb();
  const created = capsule.upsertToday(db, userA.id, 'v1', T('2027-03-17T10:00:00.000Z'));
  assert.equal(created.date, '2027-03-17');
  assert.deepEqual(created.entry, {
    body: 'v1',
    updatedAt: '2027-03-17T10:00:00.000Z',
    editCount: 1,
  });

  const edited = capsule.upsertToday(db, userA.id, 'v2 corregida', T('2027-03-17T18:00:00.000Z'));
  assert.equal(edited.date, '2027-03-17');
  assert.equal(edited.entry.body, 'v2 corregida');
  assert.equal(edited.entry.editCount, 2);
  assert.equal(edited.entry.updatedAt, '2027-03-17T18:00:00.000Z');

  // el reloj por defecto (viva) escribe sobre el día REAL, sin valores fijados
  const liveWrite = capsule.upsertToday(db, userA.id, 'guardado en el ahora');
  assert.equal(liveWrite.date, appToday(new Date()));
  assert.equal(entriesRepo.exists(db, userA.id, liveWrite.date), true);
  db.close();
});

test('rollover simulado dentro de la transacción → DayRolledError + rollback', () => {
  const { db, userA } = freshDb();
  // Medianoche Madrid (invierno) = 23:00:00.000Z. Escritura con el reloj a
  // las 22:59:59 del 17; la re-verificación dentro de la transacción ya lee el 18/03.
  const readings = [T('2027-03-17T22:59:59.500Z'), T('2027-03-17T23:00:00.100Z')];
  let i = 0;
  const clock = () => readings[Math.min(i++, readings.length - 1)];

  assert.throws(
    () => capsule.upsertToday(db, userA.id, 'casi medianoche', clock),
    (err) => {
      assert.ok(err instanceof DayRolledError);
      assert.equal(err.code, 'DAY_ROLLED'); // doc 05 §1
      assert.equal(err.attemptedDate, '2027-03-17');
      return true;
    },
  );

  // doc 03 §3: rollback — ni la fila del 17 ni una del 18 quedaron en BD.
  assert.equal(entriesRepo.exists(db, userA.id, '2027-03-17'), false);
  assert.equal(entriesRepo.exists(db, userA.id, '2027-03-18'), false);
  db.close();
});

test('rollover tras el commit (frontera sobre el propio commit) → DayRolledError', () => {
  const { db, userA } = freshDb();
  // Lecturas: dentro de la transacción todo es 17/03 (22:59:58Z, aún el 17 en
  // Madrid); el re-check POST-commit ya lee las 23:00Z → 18/03.
  const readings = [
    T('2027-03-17T22:59:58.500Z'),
    T('2027-03-17T22:59:58.600Z'),
    T('2027-03-17T23:00:00.500Z'),
  ];
  let i = 0;
  const clock = () => readings[Math.min(i++, readings.length - 1)];

  assert.throws(
    () => capsule.upsertToday(db, userA.id, 'al filo del commit', clock),
    (err) => {
      assert.ok(err instanceof DayRolledError);
      assert.equal(err.code, 'DAY_ROLLED');
      return true;
    },
  );
  // El commit llevó la fila con la fecha del 17 (comportamiento documentado);
  // el usuario debe volver a guardar, ya en el día nuevo.
  assert.equal(entriesRepo.exists(db, userA.id, '2027-03-17'), true);
  db.close();
});

test('deleteToday: borra solo la de hoy; { deleted } false si no existía', () => {
  const { db, userA, userB } = freshDb();
  entriesRepo.upsertToday(db, userA.id, '2027-03-17', 'mía');

  assert.deepEqual(capsule.deleteToday(db, userB.id, T('2027-03-17T12:00:00.000Z')), {
    deleted: false,
  }); // B no tiene frase de HOY de A ni propia: nada que borrar
  assert.equal(entriesRepo.exists(db, userA.id, '2027-03-17'), true);

  assert.deepEqual(capsule.deleteToday(db, userA.id, T('2027-03-17T20:00:00.000Z')), {
    deleted: true,
  });
  assert.equal(entriesRepo.exists(db, userA.id, '2027-03-17'), false);
  assert.deepEqual(capsule.deleteToday(db, userA.id, T('2027-03-17T22:00:00.000Z')), {
    deleted: false,
  }); // idempotente
  db.close();
});

test('deleteToday con rollover → DayRolledError y la frase de HOY sigue intacta', () => {
  const { db, userA } = freshDb();
  // El usuario borra a las 22:59:59 del 17 (Madrid); el día rueda antes del
  // re-check: borrar la de AYER (ya sellada, R4/R5) abriría un hueco retroactivo.
  entriesRepo.upsertToday(db, userA.id, '2027-03-17', 'no debe desaparecer');
  const readings = [T('2027-03-17T22:59:59.500Z'), T('2027-03-17T23:00:00.100Z')];
  let i = 0;
  const clock = () => readings[Math.min(i++, readings.length - 1)];

  assert.throws(
    () => capsule.deleteToday(db, userA.id, clock),
    (err) => {
      assert.ok(err instanceof DayRolledError);
      assert.equal(err.code, 'DAY_ROLLED');
      return true;
    },
  );
  assert.equal(entriesRepo.exists(db, userA.id, '2027-03-17'), true); // rollback preservó la fila
  db.close();
});

test('upsert/get/capsule con now por defecto: día activo real de Madrid', () => {
  const { db, userA } = freshDb();
  const date = appToday(new Date()); // día activo REAL (reloj por defecto)
  assert.deepEqual(capsule.getToday(db, userA.id).date, date);

  const put = capsule.upsertToday(db, userA.id, 'frase de ahora'); // reloj viva
  assert.ok(put.date === date);
  assert.equal(put.entry.editCount, 1);

  const got = capsule.getToday(db, userA.id);
  assert.equal(got.entry.body, 'frase de ahora');

  const activeYear = Number(date.slice(0, 4));
  const state = capsule.capsuleState(activeYear);
  assert.ok(state === 'sealed' || state === 'open');
  assert.equal(capsule.capsuleState(activeYear - 1), 'open');
  db.close();
});