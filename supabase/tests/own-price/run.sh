#!/usr/bin/env bash
# Own price a month + payments in parts (…_own_price_and_part_payments.sql).
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+
# (reusing the client-portal stubs).
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/own-price/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="own_price_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_own_price_test.sql"
