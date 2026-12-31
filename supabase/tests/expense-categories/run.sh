#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+ and
# checks expense categories: a new studio gets exactly its skin's set (the older
# default lists are skipped), a data skin uses the generic set, older names match
# the catalogue, and the catalogue is read-only for studios.
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/expense-categories/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="expense_categories_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/20_expense_categories_test.sql"
