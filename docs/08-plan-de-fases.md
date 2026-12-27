# 08 · Plan de fases y mapa de prompts

## 1. Fases

| Fase | Prompt | Entregable | Verificación |
|------|--------|------------|--------------|
| 0 ✅ | — | Documentación (docs 01–08) y prompts | Este repositorio |
| 1 | [prompt-01-fundacion.md](prompts/prompt-01-fundacion.md) | Repo + Express + `/healthz` + config + lint/ESLint + base de tests | `npm test` verde (healthz), `npm run lint` 0 errores |
| 2 | [prompt-02-base-de-datos.md](prompts/prompt-02-base-de-datos.md) | SQLite + migraciones + repositorios + seed dev | tests de migraciones/repos en `:memory:` |
| 3 | [prompt-03-logica-del-dia.md](prompts/prompt-03-logica-del-dia.md) | `tz.js`, `capsule.service`, `stats.service` | **tests de casos borde** (DST, 31-dic→1-ene, rachas, pre-registro) |
| 4 | [prompt-04-autenticacion-google.md](prompts/prompt-04-autenticacion-google.md) | OAuth Google, sesiones, `/api/me`, logout, `requireAuth`, rate-limit | flujo login simulado (e2e con strategy mock) |
| 5 | [prompt-05-api.md](prompts/prompt-05-api.md) | Todo el contrato doc 05: today/calendar/capsule/stats + errores | batería supertest que replica la tabla del doc 05 |
| 6 | [prompt-06-frontend.md](prompts/prompt-06-frontend.md) | Landing + pantalla principal + calendario + rollover + cápsula abierta | checklist visual del doc 06 con seed data |
| 7 | [prompt-07-despliegue.md](prompts/prompt-07-despliegue.md) | Producción en Contabo: systemd, Nginx, TLS, OAuth prod, backups | checklist doc 07 completo + smoke |

## 2. Reglas de ejecución

1. **Un prompt = una conversación = una fase.** No se avanza hasta que los criterios de aceptación del prompt estén verificados.
2. Al cerrar cada fase: `npm test` verde, `npm run lint` 0 errores, commit atómico con mensaje `feat(F0X): …` (o `fix(F0X): …`).
3. **Nunca** adelantar features de fases posteriores (scope creep), ni las de la hoja de ruta (doc 01 §7).
4. Si un prompt contradice a un documento de `docs/`, **gana el documento**; si faltan detalles, preguntar antes de asumir.
5. Stack fijado en doc 02 §2: nada de librerías nuevas sin necesidad manifesta (y documentar la decisión si se añade alguna).

## 3. Definition of Done global (productivo)

- [ ] Todos los tests verdes, incluidos los casos borde del doc 03 §6.
- [ ] `npm run lint` sin errores ni warnings.
- [ ] R1–R7 (doc 01 §3) verificadas a mano con datos sembrados.
- [ ] Contrato del doc 05 cubierto por tests de API.
- [ ] UI conforme al doc 06 (checklist visual) en móvil y escritorio.
- [ ] Despliegue conforme al doc 07 (checklist completo) y smoke post-deploy.
- [ ] `.env.example` actualizado y consistente con `src/config.js`.
- [ ] Backup ejecutado y restauración probada una vez.

## 4. Tamaños orientativos por fase (para el agente)

| Fase | Esfuerzo | Riesgo principal |
|------|----------|------------------|
| 1 Fundación | S | Configuración (flat config, ESM) |
| 2 BD | S | Pragmas + migraciones idempotentes |
| 3 Lógica del día | **M** | DST/rollover — cubierto con tests primero |
| 4 Auth Google | M | URIs redirect, cookies secure, mocking del flujo |
| 5 API | M | 409/403 exactly como contrato |
| 6 Frontend | M | Calendario es-ES + rollover en vivo |
| 7 Despliegue | S/M | Detalles de VM del usuario (ya resueltos en docs) |
