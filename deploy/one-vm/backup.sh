#!/bin/bash
# Makes a backup and sends it to the bucket of `.env`: docs/cloud/one-vm.md. The bucket gets
# - `days/<date>.tar.gz`: the databases and the git repositories, of the same moment;
# - `files/`: a copy of the bucket of the install.
# The volume `backup` keeps the files of the last backup, and the next one writes over them.
set -euo pipefail
cd "$(dirname "$0")"

date=$(date -u +%Y-%m-%d-%H%M)
download_days=$(grep -oP '^\s*"downloadDays":\s*\K\d+' aula-cloud-git-build.jsonc)
servers="aula-cloud-git-build aula-cloud-bff"

# Also when a step fails.
trap 'docker compose start $servers' EXIT
docker compose stop $servers

# Each database is in the file, with the command that makes it.
docker compose exec -T postgres sh -euc '
  databases=$(psql --username aula --dbname postgres --no-align --tuples-only --command \
    "SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> current_database()")
  for database in $databases; do
    pg_dump --username aula --create --clean --if-exists "$database"
  done > /backup/databases.sql'
docker compose run --rm -T rclone 'tar -czf /backup/backup.tar.gz -C / backup/databases.sql data'

docker compose start $servers
trap - EXIT

# An object never changes, so rclone sends only those that the backup does not have.
docker compose run --rm -T rclone "
  rclone copyto /backup/backup.tar.gz backup:\$BACKUP_S3_BUCKET/days/$date.tar.gz
  rclone copy --ignore-existing --exclude '/downloads/**' files:aula-cloud backup:\$BACKUP_S3_BUCKET/files
  rclone delete --min-age ${download_days}d --use-server-modtime files:aula-cloud --include '/downloads/**'"
echo "The backup $date is complete."
