#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+ and
# checks the upload log: studio admins record their own uploads only,
# personal data is scrubbed, only the platform owner reads it, bad input never raises.
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/upload-log/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="upload_log_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_upload_log_test.sql"
