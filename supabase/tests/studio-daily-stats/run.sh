#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local
# Postgres 15+ (reusing the client-portal stubs and seed) and checks the Home
# "Your studio this week" figures: the daily read for every studio, the
# first-open fallback, last week's row, studio separation and admin-only access.
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/studio-daily-stats/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="studio_daily_stats_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT

"${PSQL[@]}" -f "$PORTAL/00_stub_schema.sql"
for f in $(ls "$ROOT"/supabase/migrations/*.sql | sort); do
  sed -E '/CREATE EXTENSION IF NOT EXISTS (pg_cron|pg_net)/d' "$f" | "${PSQL[@]}" >/dev/null
done
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_studio_daily_stats_test.sql"
