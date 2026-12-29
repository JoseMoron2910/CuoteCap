#!/usr/bin/env bash
# CuoteCap — restauración interactiva de la BD (doc 07 §6, prompt-07 t1).
# Con sudo: pide (1) la copia a restaurar —ENTER = la más reciente— y muestra
# el destino; para el servicio, NO pisa la BD actual (la renombra con sufijo
# .pre-restore-<fecha>), instala la copia con dueño/permisos correctos,
# re-arranca y hace el sanity-check (SELECT count(*) FROM entries).
#
# Probar sin tocar la BD real (gate de prompt-07), sobre una copia temporal:
#   sudo CUOTECAP_DIR=/tmp/cuotecap-restore-test \
#        CUOTECAP_BACKUP_DIR=/var/backups/cuotecap \
#        CUOTECAP_SERVICE=none scripts/restore.sh
set -euo pipefail

APP_DIR="${CUOTECAP_DIR:-/opt/cuotecap}"
BACKUP_DIR="${CUOTECAP_BACKUP_DIR:-/var/backups/cuotecap}"
SERVICE="${CUOTECAP_SERVICE:-cuotecap}"
SERVICE_USER="${CUOTECAP_USER:-cuotecap}"
DB="$APP_DIR/data/cuotecap.db"

stamp() { date +%Y%m%d-%H%M%S; }
say()   { echo "[restore $(stamp)] $*"; }

if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecútalo con sudo: sudo scripts/restore.sh"
  exit 1
fi
if [ ! -d "$BACKUP_DIR" ] || ! ls "$BACKUP_DIR"/cuotecap-*.sqlite3.gz >/dev/null 2>&1; then
  echo "No hay copias en $BACKUP_DIR — ¿corrió backup.sh alguna vez?"
  exit 1
fi
if [ ! -f "$DB" ]; then
  echo "No existe $DB — ¿instalación incompleta o CUOTECAP_DIR equivocado?"
  exit 1
fi

echo "== Copias disponibles en $BACKUP_DIR =="
ls -lh "$BACKUP_DIR"/cuotecap-*.sqlite3.gz
read -r -p "¿Cuál restauro? (ENTER = la más reciente, o nombre exacto): " pick
if [ -z "$pick" ]; then
  src="$(ls -1t "$BACKUP_DIR"/cuotecap-*.sqlite3.gz | head -n 1)"
else
  case "$pick" in /*) src="$pick" ;; *) src="$BACKUP_DIR/$pick" ;; esac
fi
if [ ! -f "$src" ]; then
  echo "No encuentro la copia: '$src'"
  exit 1
fi

say "VOY A RESTAURAR: $src"
say "SOBRE:           $DB (el actual queda guardado como .pre-restore-*)"
read -r -p "Escribe RESTAURAR para confirmar: " confirm
if [ "$confirm" != "RESTAURAR" ]; then
  echo "Cancelado — no se ha tocado nada."
  exit 0
fi

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
gzip -dc "$src" > "$tmp"

# Sanity-check ANTES de parar nada: la copia debe abrirse y tener la tabla.
rows="$(sqlite3 "$tmp" 'SELECT count(*) FROM entries;')"
say "la copia abre bien y contiene $rows entradas"

if [ "$SERVICE" != "none" ]; then
  systemctl stop "$SERVICE"
else
  say "CUOTECAP_SERVICE=none: no se toca systemd (modo prueba)"
fi

mv "$DB" "$DB.pre-restore-$(stamp)"
install -o "$SERVICE_USER" -g "$SERVICE_USER" -m 0640 "$tmp" "$DB"

if [ "$SERVICE" != "none" ]; then
  systemctl start "$SERVICE"
  sleep 1
  if ! systemctl is-active --quiet "$SERVICE"; then
    say "ERROR: el servicio no levanta (revisa journalctl -u $SERVICE);"
    say "la BD previa sigue disponible en $DB.pre-restore-*"
    exit 1
  fi
fi

live="$(sudo -u "$SERVICE_USER" sqlite3 "$DB" 'SELECT count(*) FROM entries;' 2>/dev/null \
  || sqlite3 "$DB" 'SELECT count(*) FROM entries;')"
say "RESTAURADA: $DB con $live entradas"
say "las sesiones no se restauran (re-login aceptable, doc 04 §8)"