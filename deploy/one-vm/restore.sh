#!/bin/bash
# `./restore.sh <date>` puts a backup on an empty VM, and starts all: docs/cloud/one-vm.md.
set -euo pipefail
cd "$(dirname "$0")"

date=${1:?the date of the backup, for example 2026-12-31-0300}

docker compose run --rm -T rclone "
  [ -z \"\$(ls /data)\" ] || { echo 'This VM has the data of an install. A backup goes only on an empty one.'; exit 1; }
  rclone copyto backup:\$BACKUP_S3_BUCKET/days/$date.tar.gz /backup/backup.tar.gz
  tar -xzf /backup/backup.tar.gz -C /backup databases.sql"
docker compose up --detach --wait postgres s3
docker compose exec -T postgres psql --username aula --dbname postgres --quiet --output /dev/null \
  --set ON_ERROR_STOP=1 --file /backup/databases.sql
docker compose run --rm -T rclone '
  rclone copy backup:$BACKUP_S3_BUCKET/files files:aula-cloud
  tar -xzf /backup/backup.tar.gz -C / data
  rm /backup/*'
docker compose up --detach
echo "The backup $date is back."
