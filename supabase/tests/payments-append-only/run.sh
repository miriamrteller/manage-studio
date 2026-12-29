#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks that payments are
# append-only: no signed-in user can change or delete one; server code may only
# move a payment through its life; corrections are new rows.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/payments-append-only/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="payments_append_only_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_payments_append_only_test.sql"
