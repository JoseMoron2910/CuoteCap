# RUNBOOK-PROD — CuoteCap en la VM de Contabo (fase 7)

> **Cómo usarlo**: ejecuta bloque a bloque, en orden, y verifica la **salida esperada** de cada uno antes de continuar; si algo falla, diagnóstico y repetir el bloque, nunca avanzar a ciegas. Pega las salidas al validador para cerrar los gates de `docs/prompts/prompt-07-despliegue.md`.
>
> **SustITUYE** `cuotecap.example.com` por tu subdominio real en TODO lo que sigue (DNS, nginx, certbot, `.env` y Google Cloud Console). Repo: `https://github.com/JoseMoron2910/CuoteCap.git`.

## 0) Requisitos previos (doc 07 §1)

**0.1 — Registro DNS**: registro `A` de `cuotecap.example.com` → IP pública de la VM.

```bash
dig +short cuotecap.example.com A
```
**Salida esperada**: la IP pública de la VM (una línea; si sale vacío, crea primero el registro en el panel de tu dominio y espera a la propagación).

**0.2 — Reloj y zona** (crítico: el sellado de medianoche depende del reloj):

```bash
timedatectl
```
**Salida esperada**: `System clock synchronized: yes` y `Time zone: Europe/Madrid`. Si la zona no es esa:

```bash
sudo timedatectl set-timezone Europe/Madrid
```

**0.3 — Node.js 22 LTS + sqlite3** (sqlíte lo usa `backup.sh`/`restore.sh`; Nginx ya existe en la VM):

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs sqlite3
node -v && sqlite3 --version | head -n1
```
**Salida esperada**: `v22.x.y` y la versión de sqlite3. Si faltara certbot: `sudo apt-get install -y certbot python3-certbot-nginx`.

## 1) Código y usuario de servicio (doc 07 §2)

```bash
sudo adduser --system --group --home /opt/cuotecap cuotecap
sudo git clone https://github.com/JoseMoron2910/CuoteCap.git /opt/cuotecap
sudo chown -R cuotecap:cuotecap /opt/cuotecap
cd /opt/cuotecap && sudo -u cuotecap npm ci --omit=dev
```
**Salida esperada**: `added N packages` sin errores (better-sqlite3 baja binario precompilado, no compila).

**1.2 — `.env` de producción** (los valores de Google pueden quedar vacíos hasta el paso 5):

```bash
cd /opt/cuotecap
openssl rand -base64 48        # -> pégalo en SESSION_SECRET
sudo -u cuotecap cp .env.example .env && sudo -u cuotecap nano .env
```

Valores exactos:

```dotenv
PORT=3210
BASE_URL=https://cuotecap.example.com
APP_TIMEZONE=Europe/Madrid
SESSION_SECRET=<pega la salida de openssl rand -base64 48>
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
PHRASE_MAX_CHARS=500
NODE_ENV=production
```

**Permisos y migración** (doc 07 §8: `.env` nunca legible por otros):

```bash
sudo chown cuotecap:cuotecap .env && sudo chmod 600 .env
sudo -u cuotecap npm run migrate
```
**Salida esperada**: `[migrate] Aplicada: 001-init.sql` y `[migrate] 1 migracion(es) aplicada(s) sobre data/cuotecap.db`.

## 2) Servicio systemd (doc 07 §2)

```bash
sudo cp /opt/cuotecap/deploy/cuotecap.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now cuotecap
sleep 2 && systemctl status cuotecap --no-pager | head -n12
```
**Salida esperada**: `Active: active (running)` y una línea de log JSON tipo
`{"event":"server.listening","url":"http://127.0.0.1:3210",…,"timezone":"Europe/Madrid","nodeEnv":"production"}`
(se ve completa con `journalctl -u cuotecap -n 5 --no-pager`). Si falla al primer intento: `journalctl -u cuotecap -n 30 --no-pager` suele enseñar el motivo (.env mal formado, permisos de `data/`…).

**Gate — solo localhost** (rompt-07):

```bash
ss -ltnp | grep 3210
```
**Salida esperada**: `LISTEN 127.0.0.1:3210` — solo en loopback. Si saliera `0.0.0.0:3210`, para y avisa.

## 3) Vhost Nginx (doc 07 §3) — sin romper las webs ya existentes

```bash
sudo cp /opt/cuotecap/deploy/nginx-cuotecap.conf /etc/nginx/sites-available/cuotecap
sudo sed -i 's/cuotecap\.example\.com/TU-SUBDOMINIO-REAL/g' /etc/nginx/sites-available/cuotecap
sudo grep -n server_name /etc/nginx/sites-available/cuotecap   # verifica el reemplazo
sudo ln -s /etc/nginx/sites-available/cuotecap /etc/nginx/sites-enabled/
sudo nginx -t
```
**Salida esperada**: `syntax is ok` y `test is successful` (el vhost arranca aún sin certificados con el bloque 443 pendiente — certbot lo rellena en el paso 4; el `nginx -t` puede quejarse de falta de `ssl_certificate` si certbot aún no tocó el fichero: si pasa eso, comenta temporalmente el bloque `listen 443` completo, recarga, descomenta tras certbot).

```bash
sudo systemctl reload nginx
curl -s -o /dev/null -w '%{http_code}\n' https://OTRA-WEB-QUE-YA-VIVIA/
```
**Salida esperada**: `200` — **regresión cero** con el resto de webs de la VM.

## 4) HTTPS con certbot (doc 07 §4)

```bash
sudo certbot --nginx -d cuotecap.example.com
```
**Salida esperada**: `Successfully deployed certificate for cuotecap.example.com to nginx` y renovación automática activa (`sudo certbot renew --dry-run` la confirma sin tocar nada).

```bash
curl -sI https://cuotecap.example.com/ | head -n1
```
**Salida esperada**: `HTTP/2 200`.

## 5) Login con Google real (doc 07 §4)

1. **Google Cloud Console** → proyecto 「CuoteCap」.
2. *OAuth consent screen*: External; nombre `CuoteCap`; tu email de soporte; scopes `openid`, `userinfo.email`, `userinfo.profile`; **publicar en producción** (el registro abierto es el punto, doc 01).
3. *Credentials* → **OAuth Client ID** (Web application) → Authorized redirect URI **exacto**: `https://cuotecap.example.com/auth/google/callback`. (Para desarrollo local, un segundo Client ID con `http://localhost:3210/auth/google/callback` — Google no admite IPs desnudas.)
4. Pega ambos valores al `.env` y reinicia:

```bash
sudo nano /opt/cuotecap/.env     # GOOGLE_CLIENT_ID=… / GOOGLE_CLIENT_SECRET=…
sudo systemctl restart cuotecap && sleep 1 && systemctl is-active cuotecap
```
**Salida esperada**: `active`.

**Gate navegador**: `https://cuotecap.example.com` → 「Entrar con Google」 → escribe la frase de hoy → Guardar (aparece 「✓ Guardada hh:mm · 1✎」 y el toast) → cierra sesión → vuelve a entrar: la frase sigue ahí.

## 6) Contrato por curl, sin sesión

```bash
curl -s https://cuotecap.example.com/healthz
curl -sI http://cuotecap.example.com/ | head -n3
curl -sI https://cuotecap.example.com/ | grep -i strict-transport-security
curl -s https://cuotecap.example.com/api/me
```
**Salida esperada**:
- `{"ok":true,"uptimeSec":…,"today":"<hoy en Madrid>","timeUtc":"…Z"}`
- `301` con `Location: https://cuotecap.example.com/`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `{"error":{"code":"NOT_AUTHENTICATED",…}}` (401 del contrato, doc 05 §1)

## 7) Backups (doc 07 §6)

**Primera copia a mano + evidencia**:

```bash
sudo mkdir -p /var/backups/cuotecap
sudo /opt/cuotecap/scripts/backup.sh
ls -lh /var/backups/cuotecap/
```
**Salida esperada**: log `OK: 1 copia(s) en /var/backups/cuotecap` y el fichero `cuotecap-<fecha>.sqlite3.gz`.

**Cron nocturno** (04:15 UTC de la VM):

```bash
sudo crontab -e
# añade:
# 15 4 * * *  /opt/cuotecap/scripts/backup.sh >> /var/log/cuotecap-backup.log 2>&1
```

**Restauración probada sobre copia temporal, sin tocar la BD real** (gate prompt-07):

```bash
sudo rm -rf /tmp/cuotecap-restore-test
sudo mkdir -p /tmp/cuotecap-restore-test/data
sudo cp /opt/cuotecap/data/cuotecap.db /tmp/cuotecap-restore-test/data/cuotecap.db
sudo CUOTECAP_DIR=/tmp/cuotecap-restore-test CUOTECAP_SERVICE=none CUOTECAP_USER=root \
     /opt/cuotecap/scripts/restore.sh
systemctl is-active cuotecap
```
**Salida esperada**: eliges la copia (ENTER), confirmas escribiendo `RESTAURAR`, y el script reporta `la copia abre bien y contiene N entradas` + `RESTAURADA: /tmp/cuotecap-restore-test/data/cuotecap.db con N entradas`. El servicio **sigue `active` todo el rato** (nunca se paró) y `/opt/cuotecap/data/cuotecap.db` no cambia.

## 8) Smoke final

```bash
/opt/cuotecap/scripts/smoke.sh https://cuotecap.example.com
```
**Salida esperada**: los 4 checks en `OK` y `SMOKE OK (4/4)`.

## 9) Cierre de fase

- `cd /opt/cuotecap && sudo -u cuotecap npm audit` → sin vulnerabilidades altas.
- Checklist de seguridad del doc 07 §8, casilla a casilla con evidencia.
- DoD global del doc 08 §3 → etiqueta `v1.0.0` (la coloca el validador en el repo local).
- Monitor mínimo (doc 07 §7): uptime-kuma o cron+curl contra `/healthz`.