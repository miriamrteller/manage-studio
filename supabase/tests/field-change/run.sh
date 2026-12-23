#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks the bug fix:
# Changing the field of business keeps whether clients sign a health declaration,
# and a studio admin can't change the field after sign-up (support still can).
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/field-change/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="field_change_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT

"${PSQL[@]}" -f "$PORTAL/00_stub_schema.sql"
for f in $(ls "$ROOT"/supabase/migrations/*.sql | sort); do
  sed -E '/CREATE EXTENSION IF NOT EXISTS (pg_cron|pg_net)/d' "$f" | "${PSQL[@]}" >/dev/null
done
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_field_change_test.sql"
"${PSQL[@]}" -f "$HERE/30_field_fixed_test.sql"
