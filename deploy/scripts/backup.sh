#!/usr/bin/env sh
# Nightly logical backup of PostgreSQL + document storage (PREPARED ONLY). Schedule with cron:
#   15 2 * * * /opt/propertysphere/deploy/scripts/backup.sh >> /var/log/propertysphere-backup.log 2>&1
set -eu
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DEST=${BACKUP_DIR:-./deploy/backups}
KEEP_DAYS=${KEEP_DAYS:-14}
mkdir -p "$DEST"
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > "$DEST/db-$STAMP.dump"
docker compose run --rm --no-deps -v "$(cd "$DEST" && pwd)":/backup --entrypoint sh api -c "tar -czf /backup/storage-$STAMP.tgz -C /data storage"
find "$DEST" -type f -mtime +"$KEEP_DAYS" -delete
echo "backup ok: $DEST/db-$STAMP.dump"
