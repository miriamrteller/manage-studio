#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+ and
# checks the spreadsheet import: income and expenses come in, receipts attach to
# their income row, re-imports are skipped, undo works, and other studios can't see it.
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/finance-import/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="finance_import_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
cat "$HERE/10_finance_import_test.sql" "$HERE/30_name_batch_test.sql" | "${PSQL[@]}"
"${PSQL[@]}" -f "$HERE/20_import_never_stuck_on_a_value_test.sql"
