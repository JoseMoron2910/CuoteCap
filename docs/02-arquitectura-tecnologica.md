# 02 · Arquitectura tecnológica

## 1. Visión general

Aplicación **monolítica y minimalista**: un único proceso Node.js sirve la API JSON y el frontend estático, con una base de datos **SQLite** en fichero y **OAuth de Google** para autenticar. Nada de microservicios, colas ni CDNs: una VM small de Contabo sobra incluso con miles de usuarios.

```
                         ┌──────────────────────┐
                         │   Nginx (ya existe)  │
                         │  cuotecap.example.com│◄───(certbot: TLS)
                         └──────────┬───────────┘
                          proxy :443│ 127.0.0.1:3210
                         ┌──────────▼───────────┐
        OAuth HTTPS      │  Node.js 22 LTS      │
  Google ──────────────► │  Express 5.x         │
  accounts.google.com   │  ├─ /auth/*  (OAuth)  │
                         │  ├─ /api/*   (JSON)  │
                         │  ├─ /*       (static)│
                         │  └─ systemd unit     │
                         └───────┬──────┬───────┘
                                 │      │
                        ┌────────▼───┐ ┌▼──────────────┐
                        │SQLite      │ │sessions.sqlite │
                        │cuotecap.db │ │(express-session)│
                        │(WAL)       │ │                │
                        └────────────┘ └────────────────┘
```

## 2. Stack (obligatorio)

| Capa | Tecnología | Versión mínima | Notas |
|------|------------|----------------|-------|
| Runtime | Node.js | **22 LTS** | full-ICU incluido (imprescindible para `Intl` con zonas horarias) |
| Servidor HTTP | Express | 5.x | |
| BD | **SQLite** vía `better-sqlite3` | — | síncrono, WAL, cero administración |
| Sesiones | `express-session` + store SQLite (`connect-sqlite3` o equivalente) | — | cookie `HttpOnly`, `SameSite=Lax`, `Secure` en prod |
| OAuth | `passport` + `passport-google-oauth20` | — | scopes `openid email profile` |
| Validación | `zod` | 3.x | validación de cuerpos JSON |
| Rate-limit | `express-rate-limit` | 7.x | |
| Frontend | HTML + CSS + **JS vanilla** (ESM) | — | sin build, sin framework, servido por Express |
| Tests | `node:test` + `supertest` | — | cero configuración, correr con `npm test` |
| Lint/format | ESLint 9 (flat config) + Prettier | — | calidad de puerta: 0 errores |

**Prohibiciones en v1**: frameworks de frontend (React/Vue/…), ORM (Prisma/Sequelize), TypeScript, Docker, GraphQL, websockets. El SQL necesario es trivial y se encapsula en los repositorios de `src/db/repos/`.

## 3. Estructura del proyecto

```
cuotecap/
├─ src/
│  ├─ server.js            # arranca http (listen 127.0.0.1:PORT)
│  ├─ app.js               # middlewares + rutas + manejo de errores
│  ├─ config.js            # lee/valida .env (única fuente de configuración)
│  ├─ lib/
│  │  └─ tz.js             # appToday(), msUntilNextDay() (Europe/Madrid)
│  ├─ db/
│  │  ├─ client.js         # better-sqlite3: WAL + foreign_keys ON
│  │  ├─ migrate.js        # runner de migraciones
│  │  └─ repos/
│  │     ├─ users.repo.js
│  │     ├─ entries.repo.js
│  │     └─ stats.repo.js
│  ├─ services/
│  │  ├─ capsule.service.js    # reglas de negocio del día (doc 03)
│  │  └─ stats.service.js
│  ├─ middleware/
│  │  ├─ requireAuth.js
│  │  ├─ sameOrigin.js     # anti-CSRF para no-GET
│  │  └─ errorHandler.js
│  ├─ routes/
│  │  ├─ auth.routes.js    # /auth/google, /auth/google/callback, logout
│  │  ├─ api.routes.js     # /api/* (contrato completo en doc 05)
│  │  └─ site.routes.js    # sirve public/
├─ public/                 # index.html, styles.css, app.js, favicon
├─ migrations/             # 001-init.sql, … (solo SQL versionado)
├─ scripts/                # backup.sh para la VM, tareas dev
├─ tests/                  # unit + e2e (supertest)
├─ .env.example
├─ .gitignore              # node_modules, .env, data/
└─ package.json
```

`data/` (BD y sesiones) se crea en runtime y **nunca** se versiona.

## 4. Decisiones de arquitectura (mini-ADRs)

| Decisión | Motivo |
|----------|--------|
| **SQLite, no MySQL/PostgreSQL** | Escala real: 1 fila × usuario × día (≤365/año). WAL permite lecturas concurrentes. El backup es copiar un fichero. Cumple «BD hosteada en la MV de Contabo». Migrar a Postgres más adelante no cambia ninguna regla. |
| **“Hoy” calculado al vuelo, sin cron** | El día activo se deriva del reloj en cada request. Sin jobs desincronizables ni estados que se pierden al reiniciar. El único cron del sistema es el backup (a nivel VM). |
| **`Intl` + full-ICU para la zona horaria** | Node 22 lo trae de fábrica: formatos `YYYY-MM-DD` y DST resueltos sin dependencias. |
| **Passport + express-session, no JWT** | Revocación trivial, sin refresh de tokens, menor superficie de error. Cookie `SameSite=Lax` + chequeo de `Origin` en mutaciones cubre CSRF. |
| **Frontend vanilla servido por Express** | Una pantalla: fetch + render. Cero cadena de build. La complejidad del producto está en las reglas, no en la UI. |
| **La API de escritura no acepta fechas** | `PUT /api/today` opera implícitamente sobre «hoy»: escribir en otra fecha es imposible por construcción (R4). |
| **Cuerpos y calendarios separados** | `calendar` y `capsule` son endpoints distintos: el primero nunca viaja con cuerpos (sellado a prueba de bugs de frontend). |

## 5. Configuración (`.env`) — única fuente de verdad vía `src/config.js`

| Variable | Ejemplo | Descripción |
|----------|---------|-------------|
| `PORT` | `3210` | puerto local (bind siempre a `127.0.0.1`) |
| `BASE_URL` | `https://cuotecap.example.com` | URL pública: OAuth redirect y cookies `Secure` |
| `APP_TIMEZONE` | `Europe/Madrid` | frontera del día (R6) |
| `SESSION_SECRET` | ≥32 bytes aleatorios | firma de sesiones |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | — | credenciales OAuth (doc 07 §4) |
| `PHRASE_MAX_CHARS` | `500` | límite R7, validado con zod |
| `NODE_ENV` | `production` / `development` | |

`config.js` valida todo al arranque y **aborta** si falta algo. `.env.example` versionado; `.env` jamás.

## 6. Flujo de una petición representativa

`PUT /api/today {body}`:
1. Nginx (TLS) → Express: `sameOrigin` → `requireAuth` → rate-limit de escritura.
2. `zod`: `body` cadena 1..`PHRASE_MAX_CHARS` tras `trim` → `422 INVALID_INPUT` si no.
3. `capsule.service.upsertToday(userId, body)`:
   - transacción `BEGIN IMMEDIATE`; re-calcula `hoy`;
   - `INSERT … ON CONFLICT(user_id, entry_date) DO UPDATE` sobre la fecha de hoy;
   - si el día rodó durante la request → rollback y `409 DAY_ROLLED`.
4. Respuesta `200 {date, entry}`.

## 7. Operativa

- Memoria objetivo < 150 MB. 1.000 usuarios activos/año ≈ decenas de MB de BD.
- El proceso **nunca** escucha en una IP pública: solo `127.0.0.1`; Nginx es la única puerta.
- Hora del servidor: **NTP obligatorio** (`timedatectl` → *synchronized: yes*). El sellado es función del reloj.
- Logs: stdout estructurado (JSON por línea) → journald los persiste; Nginx registra accesos aparte.

