#!/usr/bin/env bash
# Failed monthly payment keeps its first failed date (bug 24 Dec 2026,
# …_monthly_first_failed_at.sql): set once, kept through retries and
# suspension, cleared when paid. Applies the FULL migration chain to a
# throwaway database on a local Postgres 15+ (reusing the client-portal stubs).
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/monthly-first-failed/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="monthly_first_failed_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_monthly_first_failed_test.sql"
