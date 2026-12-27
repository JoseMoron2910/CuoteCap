# CuoteCap 🕰

**Cápsula del tiempo de frases**: una frase al día, sellada hasta el año siguiente.

Escribe la frase de cada día; puedes cambiarla hasta las 00:00 (hora España). Al terminar el día queda sellada —solo se ve «completado» en el calendario— y el 1 de enero siguiente se abre la cápsula con todas tus frases del año.

## Estado del proyecto

**Fase 0 — Documentación y prompts** (actual). Aún no hay código: este repositorio contiene la especificación completa y lista de prompts listos-para-usar para construir la app por fases.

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

## Cómo construir la aplicación

Los prompts de `docs/prompts/` (00–07) están redactados para ejecutarse **en orden, uno por conversación**, con un agente de código (Cline u otro):

1. Lee [docs/prompts/prompt-00-como-usar.md](docs/prompts/prompt-00-como-usar.md) primero.
2. Ejecuta `prompt-01-fundacion.md`, verifica sus criterios de aceptación, sigue con el siguiente.
3. Al terminar `prompt-07-despliegue.md`, la app está en producción.

**Regla de oro para el agente**: si un prompt contradice a un documento de `docs/`, **gana el documento**.
