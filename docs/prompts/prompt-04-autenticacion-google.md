# prompt-04 · F4 — Autenticación con Google y sesiones

> **Lee antes de empezar**: `docs/05-api-rest.md` (§1 convenciones + errores, §2 auth, §3 `/api/me`), `docs/07-despliegue-contabo.md` §4 (Google Cloud Console), `docs/04-modelo-de-datos.md` §5 (`users.repo`), `docs/02-arquitectura-tecnologica.md` §2 (stack auth).
> **No adelantes** endpoints de datos (fase 5).

## Objetivo

Login real con Google (OAuth 2.0, registro abierto), sesiones persistentes en SQLite, cierre de sesión y el andamiaje de protección (`requireAuth`, `sameOrigin`, rate-limits) que usará la API de F5.

## Tareas

1. **Passport + estrategia Google** (`src/routes/auth.routes.js`):
   - `passport-google-oauth20`, `clientID/clientSecret` de config, `callbackURL = `${config.baseUrl}/auth/google/callback``, scopes `openid email profile`;
   - `GET /auth/google` → Google; `GET /auth/google/callback` → éxito: `users.repo.upsertFromGoogle(profile)` + sesión → `303 /`; fallo → `303 /?auth=failed`;
   - serializar por `user.id`; deserializar con `findById`.
2. **Sesiones** (`express-session`):
   - store SQLite (`connect-sqlite3`) en `data/sessions.sqlite`;
   - cookie `cuotecap_sid`: `HttpOnly`, `SameSite=Lax`, `Secure` (si `baseUrl` https), `maxAge` 30 días **deslizante**, `path=/`;
   - `resave:false`, `saveUninitialized:false`.
3. **`POST /api/auth/logout`** → `req.logout` + destrucción de sesión → `204` (requiere sesión).
4. **Middleware** en `src/middleware/`:
   - `requireAuth` → sin sesión: `401 NOT_AUTHENTICATED` (formato de error del doc 05 §1);
   - `sameOrigin` (no-GET de `/api`): `Origin` presente pero host distinto al de `baseUrl` → `403 BAD_ORIGIN`; `Origin` ausente **solo** se tolera fuera de producción (tests incluidos);
   - rate-limits de doc 05 §1: `/auth/*` 10/10 min por IP; general `/api` 300/min (factory testeable).
5. **`GET /api/me`** — contrato exacto del doc 05 §3 (`user`, `today`, `serverNowUtc`, `registeredOn` (= fecha Madrid del `created_at`), `maxChars`). Primera ruta protegida: sirve de prueba de todo el andamiaje.
6. **Login de desarrollo**: `GET /auth/dev-login` — **solo si `NODE_ENV !== 'production'`**: hace login como usuario dev sembrado (o lo crea tipo `dev@cuotecap.local` con `google_sub='dev-local'`) y redirige a `/`. Es imprescindible para desarrollar la UI (F6) y los e2e sin Google.
7. **`errorHandler`**: mapa de errores dominio→HTTP listo (`DayRolledError`→409, `SealedError`→403) aunque aún no se usen.

## Tests (supertest + BD `:memory:`)

- `/api/me` sin sesión → `401` con `{error:{code:"NOT_AUTHENTICATED"}}` exacto.
- Con `agent` de supertest: `GET /auth/dev-login` → redirección a `/`; luego `GET /api/me` → `200` con todos sus campos y `registeredOn` correcto (fecha Madrid derivada del `created_at` UTC, probada con instantes dentro y fuera del horario de verano).
- `POST /api/auth/logout` → `204`; siguiente `/api/me` → `401`.
- `sameOrigin`: `PUT` (endpoint *stub* temporal solo para el test si hace falta) con `Origin` ajeno → `403 BAD_ORIGIN`.
- Config store: cookies con nombre `cuotecap_sid` + flags (test unitario de la configuración).
- Estrategia Google: test unitario del `verify` callback con perfil fake → usuario creado/actualizado (`upsertFromGoogle` ya testeado en F2; aquí solo cableado).

## Criterios de aceptación

- [ ] Flujo dev (`/auth/dev-login`) funciona de punta a punta en local: entras, `/api/me` responde, sales y da `401`.
- [ ] `curl http://localhost:3210/api/me` sin cookie → `401` con el JSON de error del contrato.
- [ ] Rate-limiters y `sameOrigin` con tests propios o verificación de wiring.
- [ ] `/auth/dev-login` responde `404` si `NODE_ENV=production` (test).
- [ ] Documenta en un comentario de `.env.example` cómo crear credenciales Google reales (resumen del doc 07 §4).
- [ ] lint 0; suite verde; commit `feat(F04): oauth google + sesiones + middlewares`.

## Fuera de alcance

`/api/today` y demás endpoints de datos (F5), frontend, despliegue real (F7).
