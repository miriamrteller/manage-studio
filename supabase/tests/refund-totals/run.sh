#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database and checks that every income total
# counts a refund once: a payment refunded in full adds up to nothing, a part refund takes off
# only the part, and a refund counts on the day it was given (31 Dec 2026 bug).
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/refund-totals/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="refund_totals_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_refund_totals_test.sql"
