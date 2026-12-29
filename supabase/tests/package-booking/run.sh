#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks package booking options:
# online booking switch, price display and deposit on the public booking list, free times and holds.
# Then booking dates, free codes, one-email codes and the video link (30_).
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/package-booking/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="package_booking_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT

"${PSQL[@]}" -f "$PORTAL/00_stub_schema.sql"
for f in $(ls "$ROOT"/supabase/migrations/*.sql | sort); do
  sed -E '/CREATE EXTENSION IF NOT EXISTS (pg_cron|pg_net)/d' "$f" | "${PSQL[@]}" >/dev/null
done
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_package_booking_test.sql"
"${PSQL[@]}" -f "$HERE/30_booking_dates_free_codes_test.sql"
