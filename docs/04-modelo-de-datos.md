# 04 · Modelo de datos

## 1. Generalidades

- Motor **SQLite** (`better-sqlite3`): fichero `data/cuotecap.db` + modo **WAL** (`-wal`, `-shm`).
- Sesiones en fichero separado `data/sessions.sqlite` (desechable: no se respalda).
- PRAGMAs obligatorios en `src/db/client.js`: `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`, `synchronous=NORMAL`.
- `entry_date` → `TEXT` ISO `YYYY-MM-DD` (el orden lexicográfico es el cronológico → rangos de año/cápsula triviales).
- `created_at`/`updated_at` → `TEXT` ISO 8601 **UTC** (con `Z`).

## 2. Esquema — `migrations/001-init.sql`

```sql
CREATE TABLE IF NOT EXISTS schema_migrations (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  google_sub    TEXT NOT NULL UNIQUE,   -- subject estable de Google (nunca el email como clave)
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  picture_url   TEXT,
  created_at    TEXT NOT NULL,          -- UTC; define registeredOn (doc 03 §1)
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS entries (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_date TEXT    NOT NULL,          -- YYYY-MM-DD (día CÁPSULA, en APP_TIMEZONE)
  body       TEXT    NOT NULL CHECK (length(trim(body)) > 0),
  created_at TEXT    NOT NULL,          -- UTC ISO 8601
  updated_at TEXT    NOT NULL,          -- UTC ISO 8601
  edit_count INTEGER NOT NULL DEFAULT 1,
  UNIQUE (user_id, entry_date)          -- R1: una frase por usuario y día
);
```

**Nota**: no hay tabla `capsules`. El año de una cápsula es el prefijo de `entry_date`, y su estado (sellada/abierta) es función del reloj (doc 03 §4). Menos estado persistido = menos inconsistencias.

## 3. Índices

`UNIQUE(user_id, entry_date)` crea el índice que cubre:
- punto: entrada de hoy, verificar completado;
- rango: `entry_date BETWEEN 'YYYY-01-01' AND 'YYYY-12-31'` (calendario, cápsula, rachas).

No se añade ningún índice más en v1 (ver medición antes de optimizar).

## 4. Migraciones

- Carpeta `migrations/NNN_nombre.sql`, ordenadas lexicográficamente.
- Runner `src/db/migrate.js`: aplica pendientes en transacción individual y registra en `schema_migrations`; idempotente; `--status` lista el estado.
- Comandos: `npm run migrate` (arranque/despliegue) y `npm run migrate:status`.
- La BD de datos de prueba en tests se crea en memoria (`:memory:`) ejecutando las mismas migraciones.

## 5. Repositorios (contrato de funciones)

| Módulo | Funciones |
|--------|-----------|
| `users.repo.js` | `upsertFromGoogle({google_sub,email,name,picture_url})` → crea si no existe (`created_at=now`) o actualiza perfil + `last_login_at`; `findById(id)` |
| `entries.repo.js` | `upsertToday(userId, today, body)` (transacción con re-check), `getByDate(userId, date)`, `deleteByDate(userId, date)`, `listYear(userId, year)` → asc por fecha, `completedDates(userId, year)` → `[ 'YYYY-MM-DD', … ]`, `exists(userId, date)` |
| `stats.repo.js` | (v1) se apoya en `completedDates` + cálculo de rachas en el service (doc 03 §5); si se mide lentitud, se baja a SQL puro |

Ningún repo acepta SQL arbitrario; los servicios **nunca** tocan la BD directamente.

## 6. Reglas de integridad

- `body`: 1..`PHRASE_MAX_CHARS` tras trim se valida en la API (zod) **antes** del repo; el `CHECK` de BD es red de seguridad final.
- `updated_at` se toca en cada guardado de hoy; `edit_count` solo incrementa (auditoría ligera).
- Toda query incluye `user_id`: el aislamiento entre cápsulas es estructural (sin WHERE user_id no hay resultados).

## 7. Herramientas de desarrollo

- `npm run seed:dev` — usuario falso + ~30 entradas alternas (para probar calendario/rachas). Solo con `NODE_ENV=development`.
- `npm run db:reset` — borra `data/` (usar solo en desarrollo).

## 8. Backups (resumen; procedimiento completo en doc 07 §6)

- Nocturno (cron VM): `sqlite3 data/cuotecap.db ".backup '/var/backups/cuotecap/cuotecap-YYYYMMDD.sqlite3'"` + `gzip` + rotación (7 diarios / 4 semanales / 6 mensuales).
- `.backup` funciona en caliente con WAL: sin parar el proceso.
- Restauración documentada y **probada** una vez al mes en copia clonada.
- Las sesiones no se respaldan (relogin aceptable).

## 9. Volumetría estimada

Peor caso por usuario/año: 365 filas × ~700 B ≈ 0,25 MB. Con 1.000 usuarios activos, ~250 MB/año en el escenario extremo de frases de 500 caracteres a diario; escenarios realistas quedan en decenas de MB. Irrelevante para SQLite.
