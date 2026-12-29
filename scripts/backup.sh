#!/usr/bin/env bash
# CuoteCap — backup nocturno de la BD (doc 07 §6, prompt-07 t1).
# Copia consistente con `.backup` (segura con el servicio y WAL activos) →
# gzip -9 → rotación 7 diarios / 4 semanales (lunes) / 6 mensuales (día 1),
# todo bajo lock (flock) y con log de salida por stdout (cron lo registra).
#
# Instalación (cron de root, doc 07 §6):
#   15 4 * * *  /opt/cuotecap/scripts/backup.sh >> /var/log/cuotecap-backup.log 2>&1
set -euo pipefail

APP_DIR="${CUOTECAP_DIR:-/opt/cuotecap}"
BACKUP_DIR="${CUOTECAP_BACKUP_DIR:-/var/backups/cuotecap}"
DB="$APP_DIR/data/cuotecap.db"
STAMP="$(date +%F)"

log() { echo "[$(date '+%F %T')] $*"; }

# Una sola instancia: si anoche aún no terminó, no arrastramos dos copias.
exec 9>"/var/lock/cuotecap-backup.lock"
if ! flock -n 9; then
  log "hay otra copia en marcha: salgo sin tocar nada"
  exit 0
fi

if [ ! -f "$DB" ]; then
  log "ERROR: no existe $DB — ¿instalación incompleta?"
  exit 1
fi

mkdir -p "$BACKUP_DIR"

log "copiando $DB -> $BACKUP_DIR/cuotecap-$STAMP.sqlite3"
sqlite3 "$DB" ".backup '$BACKUP_DIR/cuotecap-$STAMP.sqlite3'"
gzip -9 -f "$BACKUP_DIR/cuotecap-$STAMP.sqlite3"
log "comprimido: cuotecap-$STAMP.sqlite3.gz"

# Rotación por fecha del nombre (7/4/6, doc 07 §6): los diarios de la última
# semana se conservan todos; los lunes del último mes (≈4); el día 1 de los
# últimos ~6 meses. El resto se elimina.
cd "$BACKUP_DIR"
for file in cuotecap-*.sqlite3.gz; do
  [ -e "$file" ] || continue
  day="${file#cuotecap-}"
  day="${day%.sqlite3.gz}"
  date -d "$day" '+%F' >/dev/null 2>&1 || continue # nombre no fechado: no tocar
  age=$(( ($(date +%s) - $(date -d "$day" +%s)) / 86400 ))
  keep=false
  if [ "$age" -le 7 ]; then
    keep=true
  elif [ "$age" -le 31 ] && [ "$(date -d "$day" +%u)" = "1" ]; then
    keep=true
  elif [ "$age" -le 190 ] && [ "$(date -d "$day" +%d)" = "01" ]; then
    keep=true
  fi
  if [ "$keep" = false ]; then
    log "rotación: elimino $file (${age}d)"
    rm -f "$file"
  fi
done

log "OK: $(ls -1 cuotecap-*.sqlite3.gz 2>/dev/null | wc -l) copia(s) en $BACKUP_DIR"