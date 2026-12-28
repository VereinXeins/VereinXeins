#!/bin/bash
# Replaces the database with a dump: sudo restore.sh /opt/vereinxeins/backups/<file>.dump
set -euo pipefail
ROOT=${VX_ROOT:-/opt/vereinxeins}
dump=${1:?usage: restore.sh <file.dump>}
[[ -r $dump ]] || { echo "ERROR: cannot read $dump" >&2; exit 1; }
dc() { "$ROOT/app/compose.sh" "$@"; }
sql() { dc exec -T db psql -q -v ON_ERROR_STOP=1 -U postgres "$@"; }

exec 9>"$ROOT/.lock"
flock -n 9 || { echo "ERROR: a deployment is running." >&2; exit 1; }
if [[ -e $ROOT/undo-reset.sh ]]; then
  echo "ERROR: a reset did not finish. First run: sudo $ROOT/undo-reset.sh" >&2
  exit 1
fi

# Prepared next to the live database, so a broken dump or a failed migration changes nothing.
sql -c 'DROP DATABASE IF EXISTS vereinxeins_restore' -c 'CREATE DATABASE vereinxeins_restore OWNER vereinxeins_owner'
dc exec -T db pg_restore -U postgres --exit-on-error -d vereinxeins_restore <"$dump"
DB_NAME=vereinxeins_restore dc run --rm -T migrate
# Jobs from back then may have been done since, so they must not run again.
sql -d vereinxeins_restore -c 'TRUNCATE jobs.river_job'

# Whatever fails from here on, there is always one complete database called vereinxeins.
trap 'dc up -d --no-build' EXIT
dc stop backend
before=$("$ROOT/app/backup.sh")
echo "State before the restore: $before"
sql -c 'DROP DATABASE IF EXISTS vereinxeins_before_restore'
sql --single-transaction -c 'ALTER DATABASE vereinxeins RENAME TO vereinxeins_before_restore' \
  -c 'ALTER DATABASE vereinxeins_restore RENAME TO vereinxeins'
sql -c 'DROP DATABASE vereinxeins_before_restore WITH (FORCE)'
echo "Restored $dump"
