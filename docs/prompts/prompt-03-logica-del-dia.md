# prompt-03 · F3 — Lógica del día: «hoy», sellado, apertura y stats

> **Lee antes de empezar**: `docs/03-reglas-de-negocio.md` (TODO, es tu biblia), `docs/02-arquitectura-tecnologica.md` (§2 stack, §6 flujo), `docs/04-modelo-de-datos.md` §5.
> **No adelantes** rutas HTTP (fase 5) ni frontend (fase 6). Esta fase es **lógica pura con tests exhaustivos**.

## Objetivo

Implementar la maquinaria que da sentido al producto: día activo según Europe/Madrid, ventana de escritura sin carreras, sellado/apertura de cápsulas y estadísticas — todo inyectando el instante `now` para poder testear el paso del tiempo.

## Tareas

1. **`src/lib/tz.js`** (amplía la de F1):
   - `appToday(now = new Date(), tz = config.appTimezone)` — implementación exacta del doc 03 §2;
   - `msUntilNextDay(now, tz)` — búsqueda binaria del instante frontera en `[now, now+50 h]` (24 iteraciones) donde `appToday` cambia; devuelve ms;
   - utilidades puras de fechas ISO: `daysBetweenInclusive(a, b)`, `maxDate(a, b)`, `isBefore`, `addDays`.
2. **`src/services/capsule.service.js`** — todas las funciones aceptan `now` (por defecto `new Date()`):
   - `getToday(userId)` → `{ date, entry }` (legible siempre, doc 05);
   - `upsertToday(userId, body)`: **calcula `today` dentro de la transacción** (doc 02 §6); tras el commit re-verifica `appToday === date`; si no → `DayRolledError` (el handler lo traducirá a `409` en F5);
   - `deleteToday(userId)` → `{ deleted }`;
   - `capsuleState(year, now)` → `'sealed' | 'open'` (exactamente doc 03 §4);
   - `listCapsule(userId, year, now)` → solo si `open`; si no, `SealedError`. Orden asc; incluye `editCount`.
3. **`src/services/stats.service.js`** — definiciones **exactas** de doc 03 §5:
   - `getStats(userId, now)` → `{ todayCompleted, streakCurrent, streakBest, year: { completed, elapsed, percent } }`;
   - rango `ini = max(YYYY-01-01, registeredOn)`; nunca cuenta días pre-registro;
   - `percent` redondeado a 1 decimal; rachas cortan en hueco y en `ini`; `streakCurrent` termina hoy (si completado) o ayer.
4. **Errores de dominio**: `DayRolledError`, `SealedError` en `src/lib/errors.js` (clases con `code`=`DAY_ROLLED`/`CAPSULE_SEALED`).

## Tests obligatorios (`tests/` con `node:test`) — sin todos ellos no hay fase

**Día activo (tz.js):**
- `2027-03-17T22:59:59.999Z` → `2027-03-17`; `…T23:00:00.000Z` → `2027-03-18` (medianoche Madrid).
- **DST primavera** (cambio de hora real UE 2027-03-28): el día rueda a las 00:00 locales aunque la noche tenga 23 h.
- **DST otoño** (2027-10-31, noche de 25 h): idem al revés.
- **Año nuevo**: `2027-12-31T22:59:59.999Z` → 2027-12-31; `23:00:00Z` → `2028-01-01` y `capsuleState(2027)` pasa de `sealed` a `open`.
- 29-feb: `2028-02-29` es un «hoy» válido y ordinario.
- Fuzz: 1.000 instantes aleatorios → `msUntilNextDay > 0` y `appToday(now + ms) !== appToday(now)`.

**Sellado/cápsula:**
- Entrada de ayer: `getToday` no la devuelve (es de otro día); `listCapsule(year actual)` → `SealedError`; `capsuleState` correcto por año.
- Rollover simulado: escribir con `now` pre-medianoche y re-verificación post-medianoche → `DayRolledError`.

**Stats (fixtures en BD de prueba):**
- Usuario del 1-ene con enero completo + hueco el 1-feb + 2-feb… → rachas y porcentaje según doc 03 §5 (calcula a mano los valores esperados en los asserts).
- Alta a mitad de año (15-mar): días 1–14 de marzo no cuentan ni hunden el %; `ini = 2027-03-15`.
- Hoy sin frase → `streakCurrent` termina ayer; hoy con frase → termina hoy.
- Racha máx no se «fuga» del año activo.

## Criterios de aceptación

- [ ] Todos los tests anteriores existen y están **verdes** (es la garantía del producto).
- [ ] Ninguna función de dominio consulta el reloj global sin inyección (`now` param por defecto).
- [ ] `listCapsule` jamás devuelve cuerpos de años sellados (test lo intenta).
- [ ] lint 0 errores; suite global verde; commit `feat(F03): logica del dia + sellado + stats`.

## Fuera de alcance

Express routes, JSON, sesiones, UI. Solo dominio + tests.
