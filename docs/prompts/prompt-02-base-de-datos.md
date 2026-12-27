# prompt-02 · F2 — Base de datos (SQLite) y repositorios

> **Lee antes de empezar**: `docs/04-modelo-de-datos.md` (todo), `docs/02-arquitectura-tecnologica.md` §3, `docs/03-reglas-de-negocio.md` (§1 definiciones, §3 ventana de escritura).
> **No adelantes** casos de uso de negocio (sellado/rachas: fase 3) ni rutas HTTP (fases 4–5).

## Objetivo

Capa de datos al completa: cliente SQLite con pragmas, sistema de migraciones versionado, repositorios con el contrato exacto del doc 04 §5, seed de desarrollo y tests.

## Tareas

1. **`src/db/client.js`** — singleton `better-sqlite3`:
   - ruta del fichero desde config (`data/cuotecap.db`, crear `data/` al iniciar);
   - PRAGMAs: `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`, `synchronous=NORMAL`;
   - exportar también una factory `createTestDb()` que abre `:memory:` aplicando migraciones (para tests).
2. **`migrations/001-init.sql`** — el DDL **exacto** del doc 04 §2 (incluye `schema_migrations`). No inventes columnas.
3. **`src/db/migrate.js`** + scripts:
   - aplica pendientes en orden lexicográfico, cada fichero en su transacción + registro en `schema_migrations`;
   - idempotente (re-ejecutar no hace nada); `migrate:status` lista aplicadas/pendientes;
   - `npm run migrate` se puede llamar desde el arranque en desarrollo (queda documentado).
4. **`src/db/repos/users.repo.js`** — `upsertFromGoogle({ google_sub, email, name, picture_url })`: inserta si no existe el `google_sub` (fija `created_at` = now UTC) o actualiza perfil + `last_login_at` = now; `findById(id)`.
5. **`src/db/repos/entries.repo.js`** — contrato doc 04 §5: `upsertToday(userId, today, body)` (dentro de transacción: `INSERT … ON CONFLICT(user_id, entry_date) DO UPDATE`, tocando `updated_at` e `edit_count = edit_count + 1`), `getByDate(userId, date)`, `deleteByDate(userId, date)`, `listYear(userId, year)` (asc), `completedDates(userId, year)`, `exists(userId, date)`, `distinctYears(userId)`.
6. **`src/db/repos/stats.repo.js`** — en v1 se apoya en `completedDates` (el cálculo vive en el service de fase 3); solo añade helpers de agregación directos si son triviales.
7. **`scripts/seed-dev.js`** (`npm run seed:dev`, solo con `NODE_ENV=development`): usuario `dev@cuotecap.local` + últimos 30 días alternos completados (para el calendario). **`db:reset`**: borra `data/` con confirmación y solo en desarrollo.
8. **Tests** (`node:test`, con `createTestDb()`):
   - migraciones: idempotencia (aplicar 2 veces = mismas tablas);
   - users: upsert crea → actualiza sin duplicar y sin cambiar `created_at`;
   - entries: upsert crea y luego actualiza (edit_count=2, updated_at cambia); única por usuario+fecha (insert directo duplicado lanza error); `listYear`/`completedDates` devuelven range correcto; **aislamiento**: usuario B jamás ve filas de A.

## Criterios de aceptación

- [ ] `npm run migrate` crea la BD y segunda ejecución es no-op (lo demuestras).
- [ ] `npm run migrate:status` distingue aplicadas/pendientes.
- [ ] Todos los tests de BD verdes en `:memory:` (sin tocar `data/`).
- [ ] `npm run seed:dev` genera el usuario y ≥30 entradas alternas (compruébalo con una query).
- [ ] Los repos fijan TODA query por `user_id` (revisión de código, sin excepciones).
- [ ] `npm run lint` 0 errores. `npm test` verde global.
- [ ] Commit: `feat(F02): sqlite + migraciones + repositorios + seed`.

## Fuera de alcance

Servicios de negocio, endpoints HTTP, decisiones de sellado (fase 3), auth (fase 4).
