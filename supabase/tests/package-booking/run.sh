#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks package booking options:
# online booking switch, price display and deposit on the public booking list, free times and holds.
# Then booking dates, free codes, one-email codes and the video link (30_), and keeping the times
# next to a booking free (40_), and moving a booking right next to itself (41_).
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
"${PSQL[@]}" -f "$HERE/41_move_next_to_itself_test.sql"

# Two people asking for the same time at the same moment (two connections): the second waits for
# the studio's lock, then sees the first hold and is refused.
AT="((now() AT TIME ZONE 'Asia/Jerusalem')::date + 14 + time '11:00') AT TIME ZONE 'Asia/Jerusalem'"
TO="((now() AT TIME ZONE 'Asia/Jerusalem')::date + 14 + time '11:20') AT TIME ZONE 'Asia/Jerusalem'"
HOLD="SELECT create_scheduling_hold('photo', 'e0000000-0000-4000-8000-000000000001', $AT, $TO, 'T', 't@x.test')"
"${PSQL[@]}" -c "BEGIN; $HOLD; SELECT pg_sleep(2); COMMIT;" >/dev/null &
FIRST=$!
sleep 0.5
if "${PSQL[@]}" -c "$HOLD" >/dev/null 2>/tmp/second_hold_$$; then
  echo "FAIL two people held the same time at once" >&2; exit 1
fi
wait "$FIRST"
grep -q "slot no longer available" /tmp/second_hold_$$ || { cat /tmp/second_hold_$$ >&2; exit 1; }
rm -f /tmp/second_hold_$$
echo "ok  two people at the same moment: one hold, the second refused"
