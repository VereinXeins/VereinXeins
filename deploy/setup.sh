#!/bin/bash
# Prepares the VM. Safe to repeat; runs before every deployment.
set -euo pipefail
ROOT=${VX_ROOT:-/opt/vereinxeins}

if [[ $(uname -m) != "${VX_ARCH:-x86_64}" ]]; then
  echo "ERROR: images are built for x86_64, this machine is $(uname -m)." >&2
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  command -v apt-get >/dev/null || { echo "ERROR: install Docker with the compose plugin first." >&2; exit 1; }
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q
  if command -v docker >/dev/null; then
    apt-get install -yq docker-compose-v2 || apt-get install -yq docker-compose-plugin
  else
    apt-get install -yq docker.io docker-compose-v2
  fi
  systemctl enable --now docker
fi

install -d -m 700 "$ROOT" "$ROOT/app" "$ROOT/backups" "$ROOT/reset-backups"

secret() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
if [[ ! -f $ROOT/secrets.env ]]; then
  # New passwords would not match an existing database.
  if docker volume inspect vereinxeins_db-data >/dev/null 2>&1; then
    echo "ERROR: $ROOT/secrets.env is missing but the database volume exists. Restore the file." >&2
    exit 1
  fi
  (
    umask 077
    printf 'DB_SUPERUSER_PASSWORD=%s\nDB_OWNER_PASSWORD=%s\nDB_APP_PASSWORD=%s\n' \
      "$(secret)" "$(secret)" "$(secret)" >"$ROOT/secrets.env.new"
  )
  mv "$ROOT/secrets.env.new" "$ROOT/secrets.env"
fi
if ! grep -q '^SETUP_CODE=' "$ROOT/secrets.env"; then
  printf 'SETUP_CODE=%s\n' "$(secret)" >>"$ROOT/secrets.env"
fi
# Encrypts the mailbox passwords in the database. With a new key every club has to enter its password again.
if ! grep -q '^MAIL_KEY=' "$ROOT/secrets.env"; then
  printf 'MAIL_KEY=%s\n' "$(secret)" >>"$ROOT/secrets.env"
fi

# Another web server (such as the pilot) must be stopped deliberately, after saving its data.
if [[ -z $(docker ps -q --filter label=com.docker.compose.project=vereinxeins --filter label=com.docker.compose.service=caddy) ]] &&
  command -v ss >/dev/null; then
  busy=$(ss -Hltnp '( sport = :80 or sport = :443 )')
  if [[ -n $busy ]]; then
    echo "ERROR: ports 80/443 are in use. Stop the other web server first (docs/deployment.md):" >&2
    echo "$busy" >&2
    exit 1
  fi
fi
