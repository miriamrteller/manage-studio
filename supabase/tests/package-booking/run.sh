#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks package booking options:
# online booking switch, price display and deposit on the public booking list, free times and holds.
# Then booking dates, free codes, one-email codes and the video link (30_), and keeping the times
# next to a booking free (40_).
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/package-booking/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="package_booking_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_package_booking_test.sql"
"${PSQL[@]}" -f "$HERE/30_booking_dates_free_codes_test.sql"
"${PSQL[@]}" -f "$HERE/40_keep_next_free_test.sql"
