# prompt-07 · F7 — Despliegue en Contabo y endurecimiento final

> **Lee antes de empezar**: `docs/07-despliegue-contabo.md` (TODO — es el runbook), `docs/08-plan-de-fases.md` §3 (DoD global).
> **Contexto**: la VM ya tiene Nginx y dominio con otras webs; el agente **no tiene SSH**: genera los artefactos y guía al humano comando a comando, verificando cada salida que este pegue de vuelta.

## Objetivo

CuoteCap en producción con HTTPS y Google login real, respaldos nocturnos probados y todos los checklist al día.

## Tareas

1. **Artefactos versionados** (copia exacta del doc 07, sin invención):
   - `deploy/cuotecap.service` (§2) y `deploy/nginx-cuotecap.conf` (§3, manteniendo `cuotecap.example.com` como marcador para que el humano lo sustituya por su subdominio real);
   - `scripts/backup.sh` (§6): `.backup` → gzip → rotación 7/4/6 con lock (`flock`) y log de salida;
   - `scripts/smoke.sh`: checks post-despliegue contra `BASE_URL` (`/healthz` 200+JSON `ok`, `/` 200, redirección 80→443, cabeceras HSTS);
   - `scripts/restore.sh`: guía interactiva (usuario, fichero destino) con parada/arranque del servicio y sanity-check (`SELECT count(*) FROM entries`).
2. **`deploy/RUNBOOK-PROD.md`**: pasos ordenados copy-paste (instalación de Node si falta, usuario de servicio, clone, `.env` de producción completo incl. `openssl rand -base64 48` para `SESSION_SECRET`, migración, systemd enable, vhost, `nginx -t`, certbot, Google Cloud Console (resumen §4 con URI de redirección exacta), cron de backup, smoke). Cada paso con su **salida esperada** para verificar.
3. **Ejecución guiada**: ir paso a paso con el humano; tras cada bloque, pegar la salida aquí y validarla antes de continuar (si algo falla: diagnosticar, corregir, repetir el bloque).
4. **Cierre de fase**: verificar íntegro el `docs/07-despliegue-contabo.md` §8 y el DoD de `docs/08-plan-de-fases.md` §3, marcando cada casilla con la evidencia (salida pegada).
5. **README**: sección 「Producción」 con enlaces al runbook y al smoke.
6. **Release**: commit `feat(F07): despliegue + backups + runbook produccion` y etiqueta `v1.0.0`.

## Verificación guiada (gate a gate)

- [ ] `timedatectl` → `synchronized: yes` y zona `Europe/Madrid` (evidencia pegada).
- [ ] `ss -ltnp | grep 3210` → escuchando **solo** en `127.0.0.1:3210`.
- [ ] `systemctl status cuotecap` → active; log inicial con `today` correcto.
- [ ] `nginx -t` ok y las webs antiguas siguen funcionando (regresión cero).
- [ ] `https://cuotecap.example.com/healthz` → `{"ok":true,…}` con redirección 80→443 y HSTS presente (`curl -I`).
- [ ] Login Google real desde un navegador: entra, escribe la frase de hoy, cierra sesión, vuelve a entrar.
- [ ] `curl` sin sesión a `/api/me` → `401` de contrato; con cookie de navegador → `200`.
- [ ] Cron de backup ejecutado a mano una vez → fichero en `/var/backups/cuotecap/` + `restore.sh` probado sobre una copia temporal (sin tocar la BD real).
- [ ] Checklist doc 07 §8 completo con evidencias.
- [ ] DoD global doc 08 §3 completo → **tag `v1.0.0`**.

## Fuera de alcance

Docker, monitorización avanzada, PWA/recordatorios, cambiar de motor de BD. Esto cierra la v1.
