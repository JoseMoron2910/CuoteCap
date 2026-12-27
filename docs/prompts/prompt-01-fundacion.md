# prompt-01 · F0 — Fundación del proyecto

> **Rol**: eres el agente de desarrollo de CuoteCap. **Lee antes de empezar**: `docs/02-arquitectura-tecnologica.md` (§2_STACK, §3 estructura, §5 config), `docs/05-api-rest.md` (§4 `/healthz`), `docs/08-plan-de-fases.md` (§2 reglas).
> **No adelantes** BD, auth, negocio ni frontend: eso son fases 2–6.

## Objetivo

Dejar el repositorio operativo: dependencias, configuración validada, servidor Express mínimo con `/healthz`, ESLint y la base de tests ejecutándose.

## Tareas

1. **`package.json`** — ESM (`"type": "module"`), fields `private`, `engines.node = ">=22"`. Scripts:
   - `start`: ejecutar `src/server.js`
   - `dev`: ídem con recarga (`node --watch`)
   - `test`: `node --test tests/`
   - `lint`: ESLint 9 flat config
   - `migrate`, `migrate:status`, `seed:dev`, `db:reset`: definidos en este orden pero **pueden quedar como stubs** que fallan con mensaje 「fase 2」(se implementan allí).
   - Dependencias (producción): `express@^5`, `dotenv`, `zod`, `express-rate-limit`, `express-session`, `connect-sqlite3`, `passport`, `passport-google-oauth20`, `better-sqlite3`.
   - Desarrollo: `eslint@^9`, `supertest`.
2. **`src/config.js`** — única lectura de `.env`; exporta `config` con los campos del doc 02 §5 (port, baseUrl, appTimezone, sessionSecret, googleClientId/Secret, phraseMaxChars, nodeEnv). Validación con `zod` que **aborta el arranque** (mensaje claro) si: falta alguna obligatoria, `BASE_URL` no es URL válida, `SESSION_SECRET` < 32 caracteres (salvo en `test`) o `APP_TIMEZONE` no es zona válida.
3. **`src/app.js`** — Express app exportable (para supertest): `trust proxy` (1, detrás de Nginx), `express.json({ limit: '64kb' })`, ruta `GET /healthz` según contrato doc 05 §4 (`{ok, uptimeSec, today, timeUtc}`; `today` via `Intl` con `APP_TIMEZONE` — puede ir en `src/lib/tz.js` ya, adelanto permitido de la **función pura** `appToday()` del doc 03 §2), y al final: manejador 404 y `errorHandler` con formato `{ "error": { "code", "message" } }` (doc 05 §1).
4. **`src/server.js`** — escuchar **solo** en `127.0.0.1:PORT` (log inicial con URL, puerto, `today`). No arrancar servidor cuando `NODE_ENV=test`.
5. **`.env.example`** — todas las variables del doc 02 §5 con valores de ejemplo y comentarios.
6. **`.gitignore`** — `node_modules/`, `.env`, `data/`, `*.log`, `.DS_Store`.
7. **`eslint.config.js`** — flat config; reglas: errores y estilo básico; 0 warnings exigidos; ignora `data/`.
8. **`tests/healthz.test.js`** — supertest + `node:test`: 200, JSON con `ok:true` y `today` con formato `YYYY-MM-DD`. **`tests/config.test.js`** — arranca sin `.env` → error capturado (no crash del runner).
9. **README** — añade sección 「Desarrollo」 con: `npm install`, copiar `.env.example`, `npm run dev`, `npm test`, `npm run lint`.

## Criterios de aceptación (verifícalos uno a uno)

- [ ] `npm install` termina sin errores en Node 22.
- [ ] `npm run dev` levanta el servidor y loggea `today` correcto en Europe/Madrid (compruébalo con la hora real).
- [ ] `curl http://127.0.0.1:3210/healthz` → `200 {"ok":true,…}` con `today` ISO.
- [ ] `npm test` verde: /healthz + config (≥2 suites).
- [ ] `npm run lint` → 0 errores, 0 warnings.
- [ ] Quitar `SESSION_SECRET` de `.env` → el arranque aborta con mensaje legible.
- [ ] La estructura coincide con doc 02 §3 en lo creado; nada extra (ni TS ni frameworks).
- [ ] Commit: `feat(F01): fundacion express + healthz + config + lint/tests`.

## Fuera de alcance

Base de datos real, migraciones, rutas `/auth` o `/api/*` (excepto healthz), frontend, Docker.
