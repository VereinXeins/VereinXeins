#!/bin/bash
# Runs once, when the database volume is empty.
set -euo pipefail

psql -v ON_ERROR_STOP=1 -v owner_password="$DB_OWNER_PASSWORD" -v app_password="$DB_APP_PASSWORD" -U postgres <<'SQL'
CREATE ROLE vereinxeins_owner LOGIN PASSWORD :'owner_password';
CREATE ROLE vereinxeins_app LOGIN PASSWORD :'app_password';
\set database vereinxeins
\i /docker-entrypoint-initdb.d/create-database.psql
SQL
