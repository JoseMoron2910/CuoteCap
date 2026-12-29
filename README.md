# CuoteCap 🕰

**Cápsula del tiempo de frases**: una frase al día, sellada hasta el año siguiente.

Escribe la frase de cada día; puedes cambiarla hasta las 00:00 (hora España). Al terminar el día queda sellada —solo se ve «completado» en el calendario— y el 1 de enero siguiente se abre la cápsula con todas tus frases del año.

## Estado del proyecto

**Fase 2 — Base de datos** (actual): SQLite vía better-sqlite3 (`data/cuotecap.db`, WAL), sistema de migraciones versionado (`migrations/`), repositorios aislados por `user_id`, seed de desarrollo y tests de BD en `:memory:`. Fases cerradas: **F1** Express 5 + `/healthz` + config validada con zod + ESLint 9 + base de tests; **F0** documentación y prompts.

## Decisiones de producto (cerradas)

| Tema | Decisión |
|------|----------|
| Concepto de cápsula | **Sellada**: el pasado solo se ve como «completado»; revelación total el 1 de enero siguiente |
| Acceso | Login con **Google** (OAuth), **registro abierto**: cada usuario tiene su propia cápsula |
| Stack | **Node.js 22 + Express 5 + SQLite** + frontend **HTML/CSS/JS puro** |
| Cambio de día | 00:00 de **Europe/Madrid** para todos los usuarios |
| Huecos | **No se rellenan**: un día sin frase queda vacío para siempre |
| v1 | MVP (frase + calendario) **+ estadísticas** (racha actual/máxima, % completado) |
| Infra | VM de **Contabo** con Nginx/dominio ya operativos; CuoteCap como un sitio más |

## Documentación

| Documento | Contenido |
|-----------|-----------|
| [docs/01-vision-y-alcance.md](docs/01-vision-y-alcance.md) | Producto, reglas de oro, alcance v1, hoja de ruta |
| [docs/02-arquitectura-tecnologica.md](docs/02-arquitectura-tecnologica.md) | Stack, componentes, decisiones (mini-ADRs), estructura |
| [docs/03-reglas-de-negocio.md](docs/03-reglas-de-negocio.md) | Día activo, escritura, sellado, apertura, huecos, stats, casos borde |
| [docs/04-modelo-de-datos.md](docs/04-modelo-de-datos.md) | Esquema SQLite, migraciones, índices, backups |
| [docs/05-api-rest.md](docs/05-api-rest.md) | Contrato REST completo: rutas, JSON, códigos de error |
| [docs/06-ui-ux.md](docs/06-ui-ux.md) | Pantalla única, calendario, estados, estilos |
| [docs/07-despliegue-contabo.md](docs/07-despliegue-contabo.md) | Nginx, systemd, TLS, Google OAuth console, backups |
| [docs/08-plan-de-fases.md](docs/08-plan-de-fases.md) | Fases de construcción y su correspondencia con prompts |

## Desarrollo

Requisito: **Node.js ≥ 22** (trae `Intl` con zonas horarias, imprescindible para el día activo).

```bash
npm install            # instalar dependencias
cp .env.example .env   # crear .env y completar los valores (en Windows: copy)
npm run dev            # servidor con recarga en http://127.0.0.1:3210
npm test               # suites node:test + supertest
npm run lint           # ESLint 9 (flat config): 0 errores, 0 warnings

# Base de datos (SQLite en data/, nunca versionada)
npm run migrate         # aplica migraciones pendientes (idempotente)
npm run migrate:status  # lista migraciones aplicadas / pendientes
npm run seed:dev        # datos dev: dev@cuotecap.local + 30 días alternos completados
npm run db:reset        # borra data/ con confirmación (solo en desarrollo)
```

Notas:

- El servidor escucha **solo en `127.0.0.1:PORT`**; Nginx (fase 7) será la única puerta pública.
- `GET /healthz` responde `{ ok, uptimeSec, today, timeUtc }` (doc 05 §4).
- `data/` se crea en runtime y **no se versiona** (.gitignore). En desarrollo el arranque (`npm run dev`) aplica las migraciones automáticamente; en producción se aplican explícitamente con `npm run migrate` durante el despliegue.
- Los tests de BD ejecutan cada prueba sobre una base `:memory:` nueva (`createTestDb()`) y jamás tocan `data/`.

## Producción (VM de Contabo)

CuoteCap corre como servicio **systemd** tras **Nginx** con HTTPS, en la VM de Contabo ya existente (doc 07 [§07-despliegue-contabo](docs/07-despliegue-contabo.md)).

- **Runbook paso a paso (con salidas esperadas)**: [deploy/RUNBOOK-PROD.md](deploy/RUNBOOK-PROD.md)
- **Smoke post-despliegue**: `scripts/smoke.sh https://<tu-subdominio>` — `/healthz`, cáscara HTTP, redirección 80→443 y HSTS.
- **Backups**: `scripts/backup.sh` (cron de root a las 04:15) y restauración interactiva con `scripts/restore.sh`.
- Artefactos de despliegue versionados: `deploy/cuotecap.service` (systemd) y `deploy/nginx-cuotecap.conf` (vhost).

## Cómo construir la aplicación

Los prompts de `docs/prompts/` (00–07) están redactados para ejecutarse **en orden, uno por conversación**, con un agente de código (Cline u otro):

1. Lee [docs/prompts/prompt-00-como-usar.md](docs/prompts/prompt-00-como-usar.md) primero.
2. Ejecuta `prompt-01-fundacion.md`, verifica sus criterios de aceptación, sigue con el siguiente.
3. Al terminar `prompt-07-despliegue.md`, la app está en producción.

**Regla de oro para el agente**: si un prompt contradice a un documento de `docs/`, **gana el documento**.
