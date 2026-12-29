#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+ and checks
# that a client the studio adds is saved with where they came from (29 Dec 2026).
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/new-client-came-from/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="new_client_came_from_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_new_client_came_from_test.sql"
