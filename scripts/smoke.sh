#!/usr/bin/env bash
# CuoteCap — smoke post-despliegue (prompt-07 t1). Cuatro checks contra BASE_URL:
#   1) /healthz responde 200 con JSON "ok":true
#   2) / (la cáscara HTML) responde 200
#   3) el puerto 80 redirige a https (301)
#   4) la respuesta HTTPS trae la cabecera Strict-Transport-Security
# Uso:  scripts/smoke.sh https://cuotecap.example.com   (o exporta BASE_URL)
set -uo pipefail

BASE="${1:-${BASE_URL:-}}"
if [ -z "$BASE" ]; then
  echo "uso: $0 https://cuotecap.example.com"
  exit 2
fi
case "$BASE" in
  https://*) ;;
  *) echo "ERROR: en producción BASE_URL debe empezar por https://"; exit 2 ;;
esac
WEB_HOST="$(printf '%s' "$BASE" | sed -e 's#^https://##' -e 's#/$##')"

fails=0
ok()  { echo "  OK  $1"; }
bad() { echo "  FALLO  $1"; fails=$((fails + 1)); }

echo "1) GET /healthz (200 + JSON ok:true)"
if body="$(curl -fsS --max-time 10 "$BASE/healthz" 2>/dev/null)" \
   && printf '%s' "$body" | grep -q '"ok":true'; then
  ok "healthz: $body"
else
  bad "healthz no responde 200 con ok:true"
fi

echo "2) GET / (cáscara HTML)"
code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$BASE/" 2>/dev/null || true)"
if [ "$code" = "200" ]; then
  ok "/ responde 200"
else
  bad "/ responde $code (esperado 200)"
fi

echo "3) Redirección 80 -> 443"
redirect="$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 10 "http://$WEB_HOST/" 2>/dev/null || true)"
if printf '%s' "$redirect" | grep -qE '^301 https://'; then
  ok "http:// redirige a https://"
else
  bad "sin redirección http→https (sale: $redirect)"
fi

echo "4) HSTS en https"
hsts="$(curl -sSI --max-time 10 "$BASE/" 2>/dev/null | grep -i '^strict-transport-security:' | tr -d '\r' || true)"
if [ -n "$hsts" ]; then
  ok "cabecera: $hsts"
else
  bad "falta Strict-Transport-Security"
fi

echo ""
if [ "$fails" -eq 0 ]; then
  echo "SMOKE OK (4/4)"
  exit 0
fi
echo "SMOKE CON FALLOS: $fails/4"
exit 1