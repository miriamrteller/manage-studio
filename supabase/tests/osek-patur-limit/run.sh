#!/usr/bin/env bash
# On a fresh database with every migration: the money get_osek_patur_year counts for the osek patur
# limit, who may read and change it, and which studios the email at 70% can go to.
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/osek-patur-limit/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="osek_patur_limit_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_osek_patur_limit_test.sql"
