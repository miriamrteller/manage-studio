#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local
# Postgres 15+ (no Supabase stack needed) and checks what a photographer
# client can read through the client portal's views / RPCs.
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/client-portal/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="client_portal_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_client_portal_rls_test.sql"
