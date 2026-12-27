#!/bin/bash
# Installs one release. Reads its settings as shell assignments from stdin:
# IMAGE_PREFIX, IMAGE_TAG, DOMAIN; optional REDIRECT_DOMAINS, SEED_PASSWORD, REGISTRY, REGISTRY_USER, REGISTRY_TOKEN.
# RESET_CONFIRMATION also replaces all data with the demo data. It has to be the same as DOMAIN.
set -euo pipefail
ROOT=${VX_ROOT:-/opt/vereinxeins}
SOURCE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REDIRECT_DOMAINS='' SEED_PASSWORD='' RESET_CONFIRMATION='' REGISTRY='' REGISTRY_USER='' REGISTRY_TOKEN=''
# shellcheck disable=SC1091
source /dev/stdin
: "${IMAGE_PREFIX:?}" "${IMAGE_TAG:?}" "${DOMAIN:?}"

if [[ -n $RESET_CONFIRMATION ]]; then
  [[ $RESET_CONFIRMATION == "$DOMAIN" ]] ||
    { echo "ERROR: the confirmation of the reset is not the domain of this server. Nothing was changed." >&2; exit 1; }
  [[ -n $SEED_PASSWORD ]] ||
    { echo "ERROR: a reset needs SEED_PASSWORD for the demo accounts. Nothing was changed." >&2; exit 1; }
  [[ -f $ROOT/release.env ]] ||
    { echo "ERROR: there is no running release to reset. Deploy without a reset first. Nothing was changed." >&2; exit 1; }
  # DOMAIN and the address of the server are separate settings, so ask the server itself which one it is.
  grep -qxF "DOMAIN=$RESET_CONFIRMATION" "$ROOT/release.env" ||
    { echo "ERROR: this server runs under another domain. Deploy without a reset first. Nothing was changed." >&2; exit 1; }
fi

exec 9>"$ROOT/.lock"
flock -n 9 || { echo "ERROR: another deployment is running." >&2; exit 1; }
# Checked for every deployment: continuing would hide which data is the right one.
if [[ -e $ROOT/undo-reset.sh ]]; then
  echo "ERROR: an earlier reset did not finish. Nothing was changed. First run on the VM: sudo $ROOT/undo-reset.sh (docs/deployment.md)" >&2
  exit 1
fi

# The output of this script ends up in public GitHub logs; details that may contain data stay on the VM.
details="$ROOT/deploy.log"
(umask 077; : >"$details")

# If the connection to GitHub breaks, the deployment still has to end in a defined state.
trap '' HUP PIPE
say() { echo "$@" || true; }

dc() { "$ROOT/app/compose.sh" "$@" </dev/null; }
sql() { dc exec -T db psql -q -v ON_ERROR_STOP=1 -U postgres "$@"; }

activate() {
  # Copied in place because containers mount subdirectories of app/.
  cp -R "$1/app/." "$ROOT/app/" &&
    cp "$1/release.env" "$ROOT/release.env"
}

start() {
  dc up -d --no-build --remove-orphans >>"$details" 2>&1 || return 1
  local _
  for _ in $(seq 30); do
    if dc exec -T caddy wget -qO /dev/null -T 3 http://backend:8080/api/health 2>/dev/null &&
      dc exec -T caddy wget -qO /dev/null -T 3 http://frontend/ 2>/dev/null; then
      dc exec -T caddy caddy reload --config /etc/caddy/Caddyfile 2>/dev/null
      return
    fi
    sleep 2
  done
  return 1
}

if [[ -n $REGISTRY_TOKEN ]]; then
  DOCKER_CONFIG=$(mktemp -d)
  export DOCKER_CONFIG
  trap 'rm -rf "$DOCKER_CONFIG"' EXIT
  # A private DOCKER_CONFIG hides plugins installed in the user's own one, not the system-wide ones.
  docker login "$REGISTRY" -u "$REGISTRY_USER" --password-stdin <<<"$REGISTRY_TOKEN" >/dev/null
fi
say "Pulling $IMAGE_TAG"
docker pull -q "$IMAGE_PREFIX-backend:$IMAGE_TAG"
docker pull -q "$IMAGE_PREFIX-frontend:$IMAGE_TAG"

previous=
if [[ -f $ROOT/release.env ]]; then
  previous="$ROOT/previous"
  rm -rf "$previous"
  mkdir -p "$previous"
  cp -R "$ROOT/app" "$ROOT/release.env" "$previous/"
fi

# Left over from a failed first deployment.
existing_data=$(docker volume ls -q --filter name=^vereinxeins_db-data$)

next="$ROOT/next"
rm -rf "$next"
mkdir -p "$next"
cp -R "$SOURCE" "$next/app"
{
  echo "IMAGE_PREFIX=$IMAGE_PREFIX"
  echo "IMAGE_TAG=$IMAGE_TAG"
  echo "DOMAIN=$DOMAIN"
  echo "REDIRECT_DOMAINS=$REDIRECT_DOMAINS"
} >"$next/release.env"

rollback() {
  if [[ -z $previous ]]; then
    say "ERROR: $1 There is no previous release to return to." >&2
    # Keeps the volumes. Without release.env the next deployment does not treat this one as a release to return to.
    dc down --remove-orphans >>"$details" 2>&1 || true
    rm -f "$ROOT/release.env"
    exit 1
  fi
  say "ERROR: $1 Returning to the previous release." >&2
  if [[ -e $ROOT/undo-reset.sh ]]; then
    if ! VX_LOCKED=1 bash "$ROOT/undo-reset.sh" >>"$details" 2>&1; then
      dc stop backend >>"$details" 2>&1 || true
      say "ERROR: that failed, the app stays stopped. Next steps: docs/deployment.md. Details on the VM: $details." >&2
      exit 1
    fi
  else
    activate "$previous" || say "ERROR: the files of the previous release could not be copied." >&2
  fi
  start || say "ERROR: the previous release is not healthy either." >&2
  exit 1
}

back_up() {
  backup=$("$ROOT/app/backup.sh" </dev/null 2>>"$details") || rollback "The backup failed. Details on the VM: $details."
  say "Backup: $backup"
}

row_counts() {
  sql -At -d "$1" -c "
    SELECT format('%I.%I', schemaname, tablename),
      (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', schemaname, tablename), false, true, '')))[1]
    FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1" 2>>"$details"
}

# The only real proof that a dump is good is restoring it and finding every row again.
verify_backup() {
  local live restored
  sql -c 'DROP DATABASE IF EXISTS vereinxeins_verify WITH (FORCE)' \
    -c 'CREATE DATABASE vereinxeins_verify OWNER vereinxeins_owner' >>"$details" 2>&1 || return 1
  "$ROOT/app/compose.sh" exec -T db pg_restore -U postgres --exit-on-error -d vereinxeins_verify <"$1" >>"$details" 2>&1 || return 1
  live=$(row_counts vereinxeins) || return 1
  restored=$(row_counts vereinxeins_verify) || return 1
  [[ -n $live && $live == "$restored" ]] || { echo "The restored backup has other rows than the database." >>"$details"; return 1; }
  sql -c 'DROP DATABASE vereinxeins_verify WITH (FORCE)' >>"$details" 2>&1
}

# Leaves the backend stopped, so nothing is written after the backup.
prepare_reset() {
  # Without undo-reset.sh, this can only be left over from a reset that succeeded except for the deletion.
  sql -c 'DROP DATABASE IF EXISTS vereinxeins_before_reset WITH (FORCE)' >>"$details" 2>&1 ||
    rollback "The remains of an earlier reset could not be deleted. Details on the VM: $details."
  say "Reset: stopping the app and saving the data"
  # Synced, because a restart of the VM must not lose the way back.
  { cp "$SOURCE/undo-reset.sh" "$ROOT/undo-reset.new" && sync && mv "$ROOT/undo-reset.new" "$ROOT/undo-reset.sh" && sync; } 2>>"$details" ||
    rollback "The way back could not be prepared. Details on the VM: $details."
  dc stop backend >>"$details" 2>&1 || rollback "The app could not be stopped."
  back_up
  # Outside of backups/, where backup.sh deletes old files.
  kept="$ROOT/reset-backups/$(basename "$backup")"
  (umask 077; cp "$backup" "$kept") 2>>"$details" || rollback "The backup could not be copied. Details on the VM: $details."
  if ! verify_backup "$kept"; then
    rm -f "$kept"
    sql -c 'DROP DATABASE IF EXISTS vereinxeins_verify WITH (FORCE)' >>"$details" 2>&1 || true
    rollback "The backup is not usable, nothing was deleted. Details on the VM: $details."
  fi
  say "Verified backup, kept until deleted by hand: $kept"
}

migrate_and_seed() {
  local database=$1
  say "Applying migrations"
  DB_NAME=$database dc run --rm -T migrate >>"$details" 2>&1 || rollback "A migration failed. Details on the VM: $details."
  if [[ -n $SEED_PASSWORD ]]; then
    export SEED_PASSWORD
    DB_NAME=$database dc run --rm -T -e SEED_PASSWORD backend seed >>"$details" 2>&1 || rollback "Creating the test accounts failed. Details on the VM: $details."
  fi
}

# The new database is complete before it takes the place of the old one, which is only renamed at first.
replace_database() {
  say "Reset: creating the new database"
  sql -c 'DROP DATABASE IF EXISTS vereinxeins_reset WITH (FORCE)' >>"$details" 2>&1 ||
    rollback "The remains of an earlier reset could not be deleted. Details on the VM: $details."
  sql -v database=vereinxeins_reset -f /docker-entrypoint-initdb.d/create-database.psql >>"$details" 2>&1 ||
    rollback "The new database could not be created. Details on the VM: $details."
  migrate_and_seed vereinxeins_reset
  sql --single-transaction -c 'ALTER DATABASE vereinxeins RENAME TO vereinxeins_before_reset' \
    -c 'ALTER DATABASE vereinxeins_reset RENAME TO vereinxeins' >>"$details" 2>&1 ||
    rollback "The databases could not be swapped. Details on the VM: $details."
}

# Before the new release is activated, because that may replace the database container.
if [[ -n $previous ]]; then
  dc up -d --wait db >>"$details" 2>&1 || rollback "The database of the previous release did not start. Details on the VM: $details."
  if [[ -n $RESET_CONFIRMATION ]]; then
    prepare_reset
  else
    back_up
  fi
fi
activate "$next" || rollback "The new release could not be installed."
dc up -d --wait db >>"$details" 2>&1 || rollback "The database did not start. Details on the VM: $details."
if [[ -z $previous && -n $existing_data ]]; then
  back_up
fi

if [[ -n $RESET_CONFIRMATION ]]; then
  replace_database
else
  migrate_and_seed vereinxeins
fi

say "Starting"
if ! start; then
  dc logs --tail 200 backend frontend caddy >>"$details" 2>&1 || true
  rollback "The new release is not healthy. Details on the VM: $details."
fi

if [[ -n $RESET_CONFIRMATION ]]; then
  # From here on the new data counts. A database that is only half deleted must never come back.
  rm "$ROOT/undo-reset.sh"
  sync
fi
# In every deployment, in case the reset before it could not do this.
sql -c 'DROP DATABASE IF EXISTS vereinxeins_before_reset WITH (FORCE)' >>"$details" 2>&1 || {
  say "ERROR: the new release is live, but the database from before a reset could not be deleted. The next deployment tries again." >&2
  exit 1
}
if [[ -n $RESET_CONFIRMATION ]]; then
  say "Reset: the previous data is deleted. Only the backups still contain it."
fi

keep=$(sed -n 's/^IMAGE_TAG=/:/p' "$ROOT/release.env" ${previous:+"$previous/release.env"})
docker images --format '{{.Repository}}:{{.Tag}}' | grep -E "^$IMAGE_PREFIX-(backend|frontend):" |
  grep -vFf <(echo "$keep") | xargs -r docker rmi >/dev/null || true
say "Deployed $IMAGE_TAG to https://$DOMAIN"
