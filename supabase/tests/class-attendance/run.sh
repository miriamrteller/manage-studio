#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks the class register:
# who can take it, marking here / not here / clearing, everyone at once, and that
# only students of the class can be marked.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/class-attendance/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="class_attendance_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_class_attendance_test.sql"
