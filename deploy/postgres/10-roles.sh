#!/bin/bash
# Runs once, when the database volume is empty.
set -euo pipefail

psql -v ON_ERROR_STOP=1 -v owner_password="$DB_OWNER_PASSWORD" -v app_password="$DB_APP_PASSWORD" -U postgres <<'SQL'
CREATE ROLE vereinxeins_owner LOGIN PASSWORD :'owner_password';
CREATE ROLE vereinxeins_app LOGIN PASSWORD :'app_password';
CREATE DATABASE vereinxeins OWNER vereinxeins_owner;
\connect vereinxeins
-- Everything a migration creates later is usable by the app without further grants.
ALTER DEFAULT PRIVILEGES FOR ROLE vereinxeins_owner GRANT USAGE ON SCHEMAS TO vereinxeins_app;
ALTER DEFAULT PRIVILEGES FOR ROLE vereinxeins_owner GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vereinxeins_app;
ALTER DEFAULT PRIVILEGES FOR ROLE vereinxeins_owner GRANT USAGE, SELECT ON SEQUENCES TO vereinxeins_app;
SQL
