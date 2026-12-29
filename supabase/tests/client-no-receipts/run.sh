#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+ and checks
# that a client's email typed on an imported payment is saved at once, and the "No receipts or
# sign-in for this client" tick (29 Dec 2026).
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/client-no-receipts/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="client_no_receipts_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_client_no_receipts_test.sql"
