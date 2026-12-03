#!/usr/bin/env bash
# Sauvegarde quotidienne de la base (cron sur le VPS). Copie de celle de `budget`.
#
# Restauration : gunzip -c backups/db-<horodatage>.sql.gz | docker compose exec -T db \
#   sh -c 'mariadb -u"$MARIADB_USER" -p"$MARIADB_PASSWORD" "$MARIADB_DATABASE"'
set -euo pipefail
cd "$(dirname "$0")"

BACKUP_DIR=backups
KEEP_DAYS=30
TS=$(date -u +%Y%m%d-%H%M%S)
OUT="$BACKUP_DIR/db-$TS.sql.gz"

mkdir -p "$BACKUP_DIR"

# Identifiants lus dans l'environnement du conteneur db. --single-transaction : instantané
# cohérent sans verrouiller les tables (InnoDB).
docker compose exec -T db sh -c \
  'mariadb-dump --single-transaction -u"$MARIADB_USER" -p"$MARIADB_PASSWORD" "$MARIADB_DATABASE"' \
  | gzip > "$OUT.tmp"

# Un dump interrompu n'a pas sa ligne finale : ne jamais le garder comme sauvegarde valide.
if ! gunzip -c "$OUT.tmp" | tail -n 1 | grep -q "Dump completed"; then
  rm -f "$OUT.tmp"
  echo "[backup] $(date -u +%FT%TZ) ÉCHEC : dump incomplet" >&2
  exit 1
fi
mv "$OUT.tmp" "$OUT"
chmod 600 "$OUT"

find "$BACKUP_DIR" -name 'db-*.sql.gz' -mtime +"$KEEP_DAYS" -delete

echo "[backup] $(date -u +%FT%TZ) ok $OUT ($(du -h "$OUT" | cut -f1))"
