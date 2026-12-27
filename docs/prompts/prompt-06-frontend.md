# prompt-06 · F6 — Frontend: pantalla única, calendario y cápsula

> **Lee antes de empezar**: `docs/06-ui-ux.md` (TODO — es tu biblia visual), `docs/05-api-rest.md` (contrato exacto), `docs/01-vision-y-alcance.md` §1 (tono del copy).
> **Reglas duras**: JS vanilla con módulos ES (sin React et al., sin build, sin webfonts). Todo texto visible en español. El reloj que manda es el del **servidor**.

## Objetivo

La experiencia completa del producto: landing con Google, pantalla principal (frase + calendario + stats + cuenta atrás con rollover en vivo) y vista de cápsula abierta.

## Tareas

1. **Servido**: `src/routes/site.routes.js` — `GET /` y `GET /capsule/:year` devuelven `public/index.html` (mismo HTML; la vista se decide por `location.pathname`); assets estáticos desde `public/`.
2. **Archivos**: `public/index.html`, `public/styles.css`, `public/app.js` (+ módulos pequeños si ayuda: `api.js`, `calendar.js`, `ui.js` — todo ESM).
3. **Helper `api.js`**: `fetch` central con JSON; `401` → redirección a `/` (sesión perdida); errores `4xx` devueltos como `{code,message}` para toasts.
4. **Landing** (sin sesión — se detecta por fallo de `/api/me`): logo/título, tagline, botón 「Entrar con Google」 (`<a href="/auth/google">`), 3 bullets del ritual (doc 01 §1) y manejo de `?auth=failed` (mensaje de error visible).
5. **Pantalla principal** (con sesión) — maqueta y estados **exactos** del doc 06 §3–§4:
   - carga inicial: `/api/me` + `/api/today` + `/api/calendar/:YEAR` + `/api/stats` (render tras las 4, con skeleton);
   - fecha larga con `Intl.DateTimeFormat('es-ES', …)`; textarea autosize; contador `n/max`; micro-copy rotativo del placeholder;
   - **Guardar** explícito: estados idle/guardando/guardado/error; 「✓ Guardada hh:mm · N✎」 tras éxito; `beforeunload` solo si hay cambios sin guardar; papelera con confirmación inline;
   - **Cuenta atrás**: calcula el desfase con `serverNowUtc` (de `/api/me`) y ejecuta localmente la misma búsqueda binaria de frontera con `Intl('Europe/Madrid')`; `setTimeout` a la frontera → **refetch completo y re-render** (rollover en vivo con pestaña abierta);
   - `409 DAY_ROLLED` al guardar → aviso no-modal 「El día cambió…」 + refetch (doc 06 §7).
6. **Calendario**: grid mensual L→D (`es-ES`); estados de día de la tabla doc 06 §4 (**colores distintos para: hoy, hoy-completado, completado sellado, hueco, futuro, pre-registro**); navegación ◀ ▶ limitada a ene–dic del año activo; tooltips `title`.
7. **Chips de stats**: 🔥 racha actual · 🏆 racha máxima · % del año (de `/api/stats`).
8. **Cápsula**: en `/capsule/:year` → `GET /api/capsule/:year`; `403` → volver a `/`; lista cronológica con fecha es-ES + frase serif; selector de años abiertos = años entre `registeredOn` y hoy−1 (sin endpoint extra); banner 「abierta 🎉» si el año abrió hace <24 h.
9. **Tema claro/oscuro** automático por `prefers-color-scheme` con variables CSS (doc 06 §6); meta `theme-color` (claro/oscuro), `lang="es"`, favicon SVG (data-URI, ⏳ dorado), meta description.
10. **Accesible**: `label` real del textarea, `aria-label` en iconos, foco visible, targets ≥44 px, sin scroll horizontal en 360 px, contraste AA.

## QA manual obligatoria (sembrando datos: `npm run seed:dev` + entrar en dev con `/auth/dev-login`)

- [ ] Landing → botón Google (o dev-login): entra y cae en la pantalla principal con fecha de HOY Madrid.
- [ ] Escribir/guardar → 「✓」 + toast; editar 2 veces → editCount sube; borrar → día vacío de nuevo.
- [ ] Contador, placeholder rotativo, beforeunload con cambios sin guardar.
- [ ] Calendario muestra los ~30 días alternos sembrados con su estado correcto (sellados) y HOY resaltado; ◀▶ no sale del año; pre-registro tachado si el usuario dev es nuevo.
- [ ] Stats coherentes con el seed.
- [ ] **Rollover en vivo sin esperar medianoche**: en dev, cambia `APP_TIMEZONE` temporalmente a una zona donde en ese momento sean ~23:50 (elige según la hora real: `Pacific/Auckland`, `America/New_York`, `Europe/Athens`…), abre la app y verifica el cambio automático de día: «ayer» pasa a estado sellado, su frase desaparece y la cuenta atrás reinicia.
- [ ] `/capsule/:year` con un año fabricado (BD de prueba) lista frases; pedir año sellado → vuelve a `/`.
- [ ] Móvil 360 px: sin overflow; tema oscuro automático.

## Criterios de aceptación

- [ ] QA anterior completo, ítem a ítem, con capturas mentales verificadas (el agente pide confirmación del humano por cada bloque).
- [ ] Sin errores en consola; `npm test` y `npm run lint` siguen verdes (no han tocado backend excepto site.routes).
- [ ] Commit: `feat(F06): frontend pantalla unica + calendario + rollover + capsula`.

## Fuera de alcance

PWA, export, recordatorios (hoja de ruta); rediseño del stack; endpoints nuevos.
