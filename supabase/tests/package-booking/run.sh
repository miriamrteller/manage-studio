#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks package booking options:
# online booking switch, price display and deposit on the public booking list, free times and holds.
# Then booking dates, free codes, one-email codes and the video link (30_), and keeping the times
# next to a booking free (40_), moving a booking right next to itself (41_), and moving a booking
# under the studio's lock (42_).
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
"${PSQL[@]}" -f "$HERE/42_move_booking_under_lock_test.sql"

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

# Two moves onto the same time at the same moment (two connections), and a move while someone holds
# that time: the second waits for the studio's lock, then sees the first and is refused (1 Jan 2027).
DAY="((now() AT TIME ZONE 'Asia/Jerusalem')::date + 17)"
T() { echo "(($DAY + time '$1') AT TIME ZONE 'Asia/Jerusalem')"; }
IDS=$("${PSQL[@]}" -tA -c "
  UPDATE offerings SET duration_mins = 20 WHERE id = 'e0000000-0000-4000-8000-000000000001';
  WITH p AS (INSERT INTO people (tenant_id, name, email) VALUES ('a0000000-0000-4000-8000-000000000001', 'Two', 'two@x.test') RETURNING id)
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at)
  SELECT 'a0000000-0000-4000-8000-000000000001', p.id, 'e0000000-0000-4000-8000-000000000001', 'active', s, s + interval '20 min'
  FROM p, (VALUES ($(T 10:00)), ($(T 10:20))) v(s) RETURNING id" | tr '\n' ' ')
read -r ONE TWO <<<"$IDS"
MOVE() { echo "SELECT move_booking('a0000000-0000-4000-8000-000000000001', '$1', $(T "$2"), $(T 11:00), $(T 11:20), false)"; }
"${PSQL[@]}" -tA -c "BEGIN; $(MOVE "$ONE" 10:00); SELECT pg_sleep(2); COMMIT;" >/tmp/first_move_$$ &
FIRST=$!
sleep 0.5
SECOND_RESULT=$("${PSQL[@]}" -tA -c "$(MOVE "$TWO" 10:20)")
wait "$FIRST"
grep -qx ok /tmp/first_move_$$ || { echo "FAIL the first move: $(cat /tmp/first_move_$$)" >&2; exit 1; }
[ "$SECOND_RESULT" = taken ] || { echo "FAIL two moves took the same time at once: $SECOND_RESULT" >&2; exit 1; }
rm -f /tmp/first_move_$$
HOLD2="SELECT create_scheduling_hold('photo', 'e0000000-0000-4000-8000-000000000001', $(T 11:40), $(T 12:00), 'T', 't@x.test')"
"${PSQL[@]}" -c "BEGIN; $HOLD2; SELECT pg_sleep(2); COMMIT;" >/dev/null &
FIRST=$!
sleep 0.5
SECOND_RESULT=$("${PSQL[@]}" -tA -c "SELECT move_booking('a0000000-0000-4000-8000-000000000001', '$TWO', $(T 10:20), $(T 11:40), $(T 12:00), false)")
wait "$FIRST"
[ "$SECOND_RESULT" = taken ] || { echo "FAIL a move took a time being held at that moment: $SECOND_RESULT" >&2; exit 1; }
echo "ok  two moves, or a move and a hold, at the same moment: one wins, the other is refused"

# A late payment bringing its booking back, and checks (43_).
"${PSQL[@]}" -f "$HERE/43_take_back_released_booking_test.sql"

# A take-back and a new hold for the same time at the same moment: the hold waits for the lock,
# then sees the booking that came back and is refused.
D="(now() AT TIME ZONE 'Asia/Jerusalem')::date + 19"
"${PSQL[@]}" -c "INSERT INTO engagements (id, tenant_id, person_id, offering_id, status, cancellation_reason, booked_starts_at, booked_ends_at)
  SELECT 'f4000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', p.id,
    'e0000000-0000-4000-8000-000000000001', 'cancelled', 'unpaid_released',
    ($D + time '11:00') AT TIME ZONE 'Asia/Jerusalem', ($D + time '11:20') AT TIME ZONE 'Asia/Jerusalem'
  FROM people p WHERE p.tenant_id = 'a0000000-0000-4000-8000-000000000001' LIMIT 1" >/dev/null
HOLD="SELECT create_scheduling_hold('photo', 'e0000000-0000-4000-8000-000000000001', ($D + time '11:00') AT TIME ZONE 'Asia/Jerusalem', ($D + time '11:20') AT TIME ZONE 'Asia/Jerusalem', 'T', 't2@x.test')"
# The time is one the booking page offers while the booking is let go (so a refusal below is the lock's doing).
"${PSQL[@]}" -c "BEGIN; $HOLD; ROLLBACK;" >/dev/null || { echo "FAIL the test time is not offered" >&2; exit 1; }
TAKE="SELECT take_back_released_booking('a0000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000001')"
"${PSQL[@]}" -c "BEGIN; $TAKE; SELECT pg_sleep(2); COMMIT;" >/dev/null &
FIRST=$!
sleep 0.5
if "${PSQL[@]}" -c "$HOLD" >/dev/null 2>/tmp/take_back_hold_$$; then
  echo "FAIL a hold took a time a late payment was bringing back" >&2; exit 1
fi
wait "$FIRST"
grep -q "slot no longer available" /tmp/take_back_hold_$$ || { cat /tmp/take_back_hold_$$ >&2; exit 1; }
rm -f /tmp/take_back_hold_$$
[ "$("${PSQL[@]}" -tAc "SELECT status FROM engagements WHERE id = 'f4000000-0000-4000-8000-000000000001'")" = "pending_payment" ] \
  || { echo "FAIL the late payment's booking did not come back" >&2; exit 1; }
echo "ok  a late payment and a new hold at the same moment: the booking comes back, the hold is refused"
