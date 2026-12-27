#!/bin/bash
# docker compose with the settings of the running release, e.g. `sudo compose.sh logs -f backend`.
set -euo pipefail
ROOT=${VX_ROOT:-/opt/vereinxeins}
exec docker compose --env-file "$ROOT/secrets.env" --env-file "$ROOT/release.env" -f "$ROOT/app/compose.yml" "$@"
