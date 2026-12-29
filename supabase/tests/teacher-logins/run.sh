#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+ and
# checks teacher logins: linking by confirmed email, the staff role following the
# staff row, a teacher seeing only their own classes, sessions and attendance, and
# "cash collected" notes from the register.
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/teacher-logins/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="teacher_logins_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
cat "$HERE/20_teacher_logins_test.sql" "$HERE/30_cash_collected_test.sql" | "${PSQL[@]}"
echo "teacher logins: all checks passed"
