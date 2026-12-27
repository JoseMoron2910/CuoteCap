# 07 · Despliegue en Contabo

> Contexto: VM con **otros sitios ya funcionando** (Nginx y dominio operativos). CuoteCap entra como un vhost más. Asumimos Ubuntu Server LTS (22.04/24.04).

## 1. Requisitos previos (checklist)

- [ ] Registro DNS `A` de `cuotecap.example.com` → IP de la VM
- [ ] Node.js 22 LTS vía NodeSource: `curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs`
- [ ] **NTP activo**: `timedatectl` → `synchronized: yes` (crítico: el sellado depende del reloj)
- [ ] Timezone del SO en `Europe/Madrid` (recomendado para logs coherentes; la lógica de la app no depende de esto, usa `APP_TIMEZONE`)

## 2. Instalación como servicio

```bash
sudo adduser --system --group --home /opt/cuotecap cuotecap
sudo git clone <repo> /opt/cuotecap && cd /opt/cuotecap
sudo -u cuotecap npm ci --omit=dev
sudo -u cuotecap cp .env.example .env   # rellenar (sección 4)
sudo -u cuotecap npm run migrate
```

`/etc/systemd/system/cuotecap.service`:

```ini
[Unit]
Description=CuoteCap app
After=network.target

[Service]
Type=simple
User=cuotecap
WorkingDirectory=/opt/cuotecap
EnvironmentFile=/opt/cuotecap/.env
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now cuotecap
journalctl -u cuotecap -f        # ver logs (confirmar "listening 127.0.0.1:3210")
```

## 3. Vhost Nginx

`/etc/nginx/sites-available/cuotecap`:

```nginx
server {
    listen 80;
    server_name cuotecap.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name cuotecap.example.com;

    # certbot rellena las directivas ssl_* (sección 4)

    location / {
        proxy_pass         http://127.0.0.1:3210;
        proxy_http_version 1.1;
        proxy_set_header   Host $host;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_read_timeout 30s;
    }

    client_max_body_size 4m;
    gzip on;
    gzip_types text/css application/javascript application/json;

    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header Content-Security-Policy "default-src 'self'; img-src 'self' https://*.googleusercontent.com data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
}
```

```bash
sudo ln -s /etc/nginx/sites-available/cuotecap /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

## 4. HTTPS y credenciales Google OAuth

1. **TLS**: `sudo certbot --nginx -d cuotecap.example.com` (la renovación automática ya está si usa certbot en el resto de webs).
2. **Google Cloud Console** → crear proyecto 「CuoteCap」:
   - *OAuth consent screen*: External; nombre CuoteCap; email de soporte; scopes `openid`, `userinfo.email`, `userinfo.profile`; **publicar en producción** (registro abierto).
   - *Credentials* → OAuth Client ID (Web application):
     - Authorized redirect URI **exacto**: `https://cuotecap.example.com/auth/google/callback`
     - Para desarrollo local, un segundo Client ID con `http://localhost:3210/auth/google/callback` (Google no admite IPs desnudas ni HTTP no-local).
   - Copiar `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` a `.env` (generar `SESSION_SECRET` con `openssl rand -base64 48`) → `sudo systemctl restart cuotecap`.

## 5. Actualizaciones (runbook)

```bash
cd /opt/cuotecap && sudo -u cuotecap git pull
sudo -u cuotecap npm ci --omit=dev && sudo -u cuotecap npm test
sudo -u cuotecap npm run migrate
sudo systemctl restart cuotecap && curl -fsS https://cuotecap.example.com/healthz
```

## 6. Backups (cron de la VM)

`scripts/backup.sh` (versionado en el repo): `sqlite3 data/cuotecap.db ".backup '/var/backups/cuotecap/cuotecap-$(date +%F).sqlite3'"` + `gzip -9` + rotación (7 diarios / 4 semanales / 6 mensuales).

```bash
sudo mkdir -p /var/backups/cuotecap
sudo crontab -e   # 15 4 * * *  /opt/cuotecap/scripts/backup.sh >> /var/log/cuotecap-backup.log 2>&1
```

**Restauración (probar 1 vez al mes)**: parar servicio → copiar el `.sqlite3` descomprimido a `data/cuotecap.db` → arrancar → `sqlite3` sanity check. Las sesiones no se respaldan (re-login aceptable).

## 7. Monitoreo mínimo

- Uptime check externo a `https://…/healthz` (uptime-kuma, o cron+curl con alerta por email/Telegram).
- Vigilar espacio en disco (rotación de backups ya lo acota).
- Opcional: smoke nocturno a las 00:05 que verifique que `/api/me.today` cambió de fecha (sella bien).

## 8. Checklist de seguridad en producción

- [ ] `.env` con permisos `600` y dueño `cuotecap` (nunca en el repo)
- [ ] Proceso escuchando solo en `127.0.0.1` (verificar con `ss -ltnp`)
- [ ] Firewall: solo 80/443/SSH abiertos (política ya existente de la VM)
- [ ] HSTS + CSP activos; cookies `Secure` (automático por https)
- [ ] `npm audit` sin vulnerabilidades altas en cada actualización
- [ ] SSH con claves y `fail2ban` (práctica ya existente de la VM)
- [ ] Secreto `SESSION_SECRET` ≥ 32 bytes aleatorios
