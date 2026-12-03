#!/usr/bin/env sh
# Restore a backup produced by backup.sh (PREPARED ONLY). Usage: restore.sh deploy/backups/db-<stamp>.dump [storage-<stamp>.tgz]
set -eu
DUMP=$1
docker compose stop api worker
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < "$DUMP"
if [ "${2:-}" != "" ]; then
  docker compose run --rm --no-deps -v "$(cd "$(dirname "$2")" && pwd)":/backup --entrypoint sh api -c "rm -rf /data/storage/* && tar -xzf /backup/$(basename "$2") -C /data"
fi
docker compose start api worker
echo "restore complete — verify with: curl -fsS http://localhost:4013/ready"
