# 05 · API REST (contrato)

## 1. Convenciones

- Todo `Content-Type: application/json; charset=utf-8`, salvo redirect de OAuth.
- **Auth por cookie de sesión** (`cuotecap_sid`): `HttpOnly`, `SameSite=Lax`, `Secure` (si `BASE_URL` es https), `path=/`, vida 30 días deslizantes.
- Anti-CSRF: toda **no-GET** de `/api` exige cabecera `Origin` cuyo host coincida con `BASE_URL` (middleware `sameOrigin`).
- Rate limits: escrituras `/api/today` 60/5 min por IP+usuario; `/auth/*` 10/10 min por IP; general 300/min. Respuesta `429` con `Retry-After`.
- Formato único de error:

```json
{ "error": { "code": "DAY_ROLLED", "message": "El día ya cambió; guarda de nuevo en el día actual." } }
```

| Código | HTTP | Cuándo |
|--------|------|--------|
| `NOT_AUTHENTICATED` | 401 | sin sesión en una ruta protegida |
| `BAD_ORIGIN` | 403 | mutación con `Origin` ajeno |
| `CAPSULE_SEALED` | 403 | leer cápsula aún sellada |
| `NOT_FOUND` | 404 | recurso inexistente |
| `INVALID_INPUT` | 422 | cuerpo/parámetros inválidos (zod) |
| `DAY_ROLLED` | 409 | el día cambió durante la escritura |
| `RATE_LIMITED` | 429 | límite de peticiones |
| `INTERNAL` | 500 | error no controlado (log + id de traza) |

## 2. Autenticación (HTML, no JSON)

| Ruta | Comportamiento |
|------|----------------|
| `GET /auth/google` | 302 a Google (scopes `openid email profile`, `state` automático) |
| `GET /auth/google/callback` | Éxito → upsert usuario + sesión → `303 /`. Fallo → `303 /?auth=failed` |
| `POST /api/auth/logout` | Destruye sesión → `204` |

## 3. Endpoints de datos (todos requieren sesión)

### `GET /api/me`
```json
{
  "user": { "id": 1, "name": "Jose", "email": "…", "pictureUrl": "…" },
  "today": "2027-03-17",
  "serverNowUtc": "2027-03-17T22:35:11.040Z",
  "registeredOn": "2027-01-04",
  "maxChars": 500
}
```

### `GET /api/today`
```json
{ "date": "2027-03-17", "entry": null }
```
o con entrada (hoy siempre es legible por su propietario):
```json
{ "date": "2027-03-17", "entry": { "body": "…", "updatedAt": "…", "editCount": 3 } }
```

### `PUT /api/today`
Request: `{ "body": "Texto de 1..maxChars tras trim" }`
- `200` → `{ "date": "2027-03-17", "entry": { … } }` (upsert implícito sobre **hoy**; no existe parámetro fecha por diseño)
- `422 INVALID_INPUT` — vacío o excede límite
- `409 DAY_ROLLED` — medianoche durante la escritura (doc 03 §3)

### `DELETE /api/today`
- `200` → `{ "deleted": true }` o `{ "deleted": false }` si no existía. Solo sobre hoy.

### `GET /api/calendar/:year`
`year` = 4 dígitos (rango aceptado 2020–2100; la UI solo pide el año activo).
```json
{ "year": 2027, "today": "2027-03-17", "registeredOn": "2027-01-04",
  "completedDays": ["2027-01-04", "2027-01-05"] }
```
**Nunca** incluye cuerpos (R3 blindada en API).

### `GET /api/capsule/:year`
Solo años **ya abiertos** (`year < año activo`).
- `200` →
```json
{ "year": 2026, "entries": [ { "date": "2026-01-01", "body": "…", "editCount": 2, "updatedAt": "…" } ] }
```
(`entries: []` si el usuario no tuvo actividad ese año)
- `403 CAPSULE_SEALED` si el año aún no ha abierto.

### `GET /api/stats`
```json
{
  "todayCompleted": true,
  "streakCurrent": 4,
  "streakBest": 27,
  "year": { "completed": 56, "elapsed": 73, "percent": 76.7 }
}
```
Definiciones exactas en doc 03 §5.

## 4. Salud

### `GET /healthz` (público, sin JSON de usuario)
```json
{ "ok": true, "uptimeSec": 3601, "today": "2027-03-17", "timeUtc": "…Z" }
```
Para monitors (uptime-kuma, cron externo…).

## 5. Notas de contrato

- Las fechas siempre ISO: `entry_date` = `YYYY-MM-DD`; timestamps ISO 8601 UTC.
- **Sin paginación** en v1: los máximos tamaños (365 entradas/cápsula) son triviales.
- `serverNowUtc` permite al cliente calcular su desfase y la cuenta atrás al sellado sin confiar en su propio reloj.
- Cambios de contrato = nueva entrada en `docs/08-plan-de-fases.md` + tests actualizados; no hay versionado de URL en v1 (único cliente: nuestro frontend).
