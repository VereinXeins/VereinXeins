#!/bin/bash
# Installs one release. Reads its settings as shell assignments from stdin:
# IMAGE_PREFIX, IMAGE_TAG, DOMAIN; optional REDIRECT_DOMAINS, SEED_PASSWORD, REGISTRY, REGISTRY_USER, REGISTRY_TOKEN.
set -euo pipefail
ROOT=${VX_ROOT:-/opt/vereinxeins}
SOURCE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REDIRECT_DOMAINS='' SEED_PASSWORD='' REGISTRY='' REGISTRY_USER='' REGISTRY_TOKEN=''
# shellcheck disable=SC1091
source /dev/stdin
: "${IMAGE_PREFIX:?}" "${IMAGE_TAG:?}" "${DOMAIN:?}"

exec 9>"$ROOT/.lock"
flock -n 9 || { echo "ERROR: another deployment is running." >&2; exit 1; }

# The output of this script ends up in public GitHub logs; details that may contain data stay on the VM.
details="$ROOT/deploy.log"
(umask 077; : >"$details")

dc() { "$ROOT/app/compose.sh" "$@" </dev/null; }

activate() {
  # Copied in place because containers mount subdirectories of app/.
  cp -R "$1/app/." "$ROOT/app/"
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
echo "Pulling $IMAGE_TAG"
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
    echo "ERROR: $1 There is no previous release to return to." >&2
    # Keeps the volumes. Without release.env the next deployment does not treat this one as a release to return to.
    dc down --remove-orphans >>"$details" 2>&1 || true
    rm -f "$ROOT/release.env"
    exit 1
  fi
  echo "ERROR: $1 Returning to the previous release." >&2
  activate "$previous"
  start || echo "ERROR: the previous release is not healthy either." >&2
  exit 1
}

back_up() {
  local file
  file=$("$ROOT/app/backup.sh" </dev/null 2>>"$details") || rollback "The backup failed. Details on the VM: $details."
  echo "Backup: $file"
}

# Before the new release is activated, because that may replace the database container.
if [[ -n $previous ]]; then
  dc up -d --wait db >>"$details" 2>&1 || rollback "The database of the previous release did not start. Details on the VM: $details."
  back_up
fi
activate "$next"
dc up -d --wait db >>"$details" 2>&1 || rollback "The database did not start. Details on the VM: $details."
if [[ -z $previous && -n $existing_data ]]; then
  back_up
fi

echo "Applying migrations"
dc run --rm -T migrate >>"$details" 2>&1 || rollback "A migration failed. Details on the VM: $details."
if [[ -n $SEED_PASSWORD ]]; then
  export SEED_PASSWORD
  dc run --rm -T -e SEED_PASSWORD backend seed >>"$details" 2>&1 || rollback "Creating the test accounts failed. Details on the VM: $details."
fi

echo "Starting"
if ! start; then
  dc logs --tail 200 backend frontend caddy >>"$details" 2>&1 || true
  rollback "The new release is not healthy. Details on the VM: $details."
fi

keep=$(sed -n 's/^IMAGE_TAG=/:/p' "$ROOT/release.env" ${previous:+"$previous/release.env"})
docker images --format '{{.Repository}}:{{.Tag}}' | grep -E "^$IMAGE_PREFIX-(backend|frontend):" |
  grep -vFf <(echo "$keep") | xargs -r docker rmi >/dev/null || true
echo "Deployed $IMAGE_TAG to https://$DOMAIN"
