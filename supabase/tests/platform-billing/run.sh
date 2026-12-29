#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks OpalSwift's own billing tables:
# only the platform owner saves or sees OpalSwift's keys; only the service role decrypts them.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/platform-billing/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="platform_billing_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT

"${PSQL[@]}" -f "$PORTAL/00_stub_schema.sql"
for f in $(ls "$ROOT"/supabase/migrations/*.sql | sort); do
  sed -E '/CREATE EXTENSION IF NOT EXISTS (pg_cron|pg_net)/d' "$f" | "${PSQL[@]}" >/dev/null
done
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_platform_billing_test.sql"
"${PSQL[@]}" -f "$HERE/30_setup_offer_test.sql"
"${PSQL[@]}" -f "$HERE/40_help_parts_test.sql"
"${PSQL[@]}" -f "$HERE/50_setup_offer_choice_test.sql"
"${PSQL[@]}" -f "$HERE/60_setup_offer_one_a_week_test.sql"
"${PSQL[@]}" -f "$HERE/70_free_until_test.sql"
"${PSQL[@]}" -f "$HERE/70_private_offer_test.sql"
"${PSQL[@]}" -f "$HERE/80_plan_ended_test.sql"
"${PSQL[@]}" -f "$HERE/80_founder_next_price_test.sql"
