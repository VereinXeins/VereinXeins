#!/bin/bash
# Returns to the release and the data from before a reset. deploy.sh puts it into $ROOT when a reset begins and removes
# it once the new release is healthy: as long as it is there, the reset is unfinished and nothing else may run.
set -euo pipefail
ROOT=${VX_ROOT:-/opt/vereinxeins}
# Reads the saved release, because the files in app/ may be incomplete. The project directory keeps the containers the same.
dc() {
  docker compose --env-file "$ROOT/secrets.env" --env-file "$ROOT/previous/release.env" \
    --project-directory "$ROOT/app" -f "$ROOT/previous/app/compose.yml" "$@" </dev/null
}
sql() { dc exec -T db psql -q -v ON_ERROR_STOP=1 -U postgres "$@"; }

if [[ -z ${VX_LOCKED:-} ]]; then
  exec 9>"$ROOT/.lock"
  flock -n 9 || { echo "ERROR: a deployment is still running on this machine. Wait for it to end." >&2; exit 1; }
fi

# The data does not depend on the files of the release, so it is put back even if they cannot be copied.
released=1
{ cp -R "$ROOT/previous/app/." "$ROOT/app/" && cp "$ROOT/previous/release.env" "$ROOT/release.env"; } || released=

dc stop backend
dc up -d --wait db
swapped=$(sql -At -c "SELECT count(*) FROM pg_database WHERE datname = 'vereinxeins_before_reset'")
if [[ $swapped == 1 ]]; then
  sql -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('vereinxeins', 'vereinxeins_before_reset')" >/dev/null
  sql --single-transaction -c 'ALTER DATABASE vereinxeins RENAME TO vereinxeins_reset' \
    -c 'ALTER DATABASE vereinxeins_before_reset RENAME TO vereinxeins'
fi
[[ -n $released ]] || { echo "ERROR: the data is back, but not the previous release. The app stays stopped." >&2; exit 1; }

dc up -d --no-build --remove-orphans
rm "$ROOT/undo-reset.sh"
sync
echo "The release and the data from before the reset are back."
