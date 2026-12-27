#!/bin/bash
# Writes a database dump to the backups folder and prints its path. Keeps the newest 14.
set -euo pipefail
ROOT=${VX_ROOT:-/opt/vereinxeins}
file="$ROOT/backups/$(date -u +%Y%m%dT%H%M%SZ).dump"

umask 077
trap 'rm -f "$file.part"' EXIT
"$ROOT/app/compose.sh" exec -T db pg_dump -U postgres -Fc vereinxeins >"$file.part"
mv "$file.part" "$file"
find "$ROOT/backups" -name '*.dump' | sort -r | tail -n +15 | xargs -r rm -f
echo "$file"
