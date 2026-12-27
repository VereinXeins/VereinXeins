#!/bin/bash
# Replaces the database with a dump: sudo restore.sh /opt/vereinxeins/backups/<file>.dump
set -euo pipefail
ROOT=${VX_ROOT:-/opt/vereinxeins}
dump=${1:?usage: restore.sh <file.dump>}
[[ -r $dump ]] || { echo "ERROR: cannot read $dump" >&2; exit 1; }
dc() { "$ROOT/app/compose.sh" "$@"; }

exec 9>"$ROOT/.lock"
flock -n 9 || { echo "ERROR: a deployment is running." >&2; exit 1; }

# Restored next to the live database first, so a broken dump changes nothing.
dc exec -T db psql -q -v ON_ERROR_STOP=1 -U postgres \
  -c 'DROP DATABASE IF EXISTS vereinxeins_restore' -c 'CREATE DATABASE vereinxeins_restore OWNER vereinxeins_owner'
dc exec -T db pg_restore -U postgres --exit-on-error -d vereinxeins_restore <"$dump"

dc stop backend
before=$("$ROOT/app/backup.sh")
echo "State before the restore: $before"
dc exec -T db psql -q -v ON_ERROR_STOP=1 -U postgres \
  -c 'DROP DATABASE vereinxeins WITH (FORCE)' -c 'ALTER DATABASE vereinxeins_restore RENAME TO vereinxeins'
dc run --rm -T migrate
dc up -d --no-build
echo "Restored $dump"
