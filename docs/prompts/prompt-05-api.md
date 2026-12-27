# prompt-05 · F5 — API REST completa

> **Lee antes de empezar**: `docs/05-api-rest.md` (contrato completo — cada tabla es tu checklist), `docs/03-reglas-de-negocio.md` (§3, §4, §5), `docs/04-modelo-de-datos.md` §5, prompts de F3–F4 (ya ejecutados).
> **No adelantes** frontend (F6).

## Objetivo

Exponer el contrato completo del doc 05 con garantías: formatos exactos, códigos exactos, sellado imposible de esquivar y `DAY_ROLLED` real.

## Tareas

1. **`src/routes/api.routes.js`** (todo bajo `requireAuth` + `sameOrigin` para no-GET):
   - `GET /api/today`, `PUT /api/today`, `DELETE /api/today`;
   - `GET /api/calendar/:year`, `GET /api/capsule/:year`, `GET /api/stats`;
   - `GET /api/me` ya existe (F4): verifica que sigue en contrato.
2. **Validación zod estricta**: `PUT /api/today` acepta **solo** `{ body: string }` (`.strict()`): `trim()` → 1..`PHRASE_MAX_CHARS`; cualquier clave extra (¡incluida una hipotética `date`!) → `422 INVALID_INPUT`. `:year` → entero 2020–2100.
3. **Wiring de dominio**: las rutas llaman a los services de F3 pasando `now` obtenible de un **reloj inyectable**: exporta `buildApp(deps = {})` donde `deps.clock` (por defecto `new Date()`) la usan los routes; `src/app.js` la reexporta configurada. Es la vía de los tests de carreras.
4. **Mapa errores→HTTP** en `errorHandler` según doc 05 §1 (DayRolled→409, Sealed→403, zod→422, no auth→401, límites→429).
5. **Rate-limit de escritura**: `PUT/DELETE /api/today` 60/5 min por IP+usuario (doc 05 §1).
6. **Sesiones**: el handler de sesión ya está (F4); nothing nuevo.

## Tests de API (supertest, BD `:memory:`) — replican la tabla del doc 05

- `GET /api/today` vacío → `{ "date": hoy, "entry": null }`; con frase → entry con `updatedAt/editCount`; **nunca** devuelve días ≠ hoy (inexistente el parámetro).
- `PUT` válido → `200 {date, entry}` y persiste (segundo GET lo ve, `editCount` sube).
- `PUT` vacío/exceso/`{"body":"x","date":"2020-01-01"}` → `422 INVALID_INPUT`.
- **Carrera auténtica**: app con `clock` de contador: 1ª lectura (transacción) devuelve `23:59:59.99Z`, re-verificación `00:00:00.001Z` → `409 DAY_ROLLED` y la BD **no** contiene la fila (rollback lógico: no se escribió con la fecha vieja; verifica el mecanismo diseñado en F3).
- `DELETE` hoy → `{deleted:true}`; repetir → `{deleted:false}`.
- `GET /api/calendar/2027` → `{year, today, registeredOn, completedDays}` — **asser empty de cuerpos**: el JSON no contiene ninguna clave `body` (recorre el objeto).
- `GET /api/capsule/2027` (año activo) → `403 CAPSULE_SEALED`; `capsule/2026` con entradas → listado asc con cuerpos; sin actividad → `entries: []`.
- `GET /api/stats` → histograma de números coherentes con fixture del test (usa seeds de F2/F3).
- Errores: `401` sin sesión en cada endpoint; `422`/`404`? año `1999` → `422`; `Origin` host ajeno en PUT → `403`; rafaga > límite con clock falso? — verifica wiring con una sola petición extra si el limiter está inyectable; si no, test unitario del limiter factory (ya de F4).
- **Aislamiento entre usuarios** (e2e): dos sesiones distintas jamás ven datos cruzados.

## Criterios de aceptación

- [ ] `apiTest` cubre **cada fila** de las tablas del doc 05 §3 (chequea el box en el commit message si quieres).
- [ ] `curl` manual contra dev server reproduce: 401, login dev, PUT 200, GET today, GET stats, 403 en capsule sellada.
- [ ] Ninguna respuesta incluye `body` de fechas selladas (el test lo garantiza estructuralmente).
- [ ] lint 0; suite verde; commit `feat(F05): api rest completa con contrato doc 05`.

## Fuera de alcance

UI, despliegue, export/PDF/recordatorios (hoja de ruta).
