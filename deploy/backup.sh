#!/usr/bin/env bash
set -euo pipefail

# Sauvegarde propre de la BDD SQLite + photos uploadées
# Usage : bash deploy/backup.sh

STAMP=$(date +"%Y%m%d-%H%M%S")
OUT_DIR="${1:-./backups}"
mkdir -p "$OUT_DIR"

ARCHIVE="${OUT_DIR}/twingo-backup-${STAMP}.tar.gz"

echo "Création de la sauvegarde ${ARCHIVE}..."
sudo docker compose -f docker-compose.prod.yml exec -T backend \
  tar -czf - -C /app data uploads > "$ARCHIVE"

chmod 600 "$ARCHIVE"
echo "Sauvegarde terminée : ${ARCHIVE}"
