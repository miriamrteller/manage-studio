#!/usr/bin/env bash
# Automatic class discounts (…_class_discounts.sql): sibling, extra class and
# early bird, added up with a cap or biggest-only, set once at enrolment.
# Applies the FULL migration chain to a throwaway database on a local Postgres
# 15+ (reusing the client-portal stubs).
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/class-discounts/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="class_discounts_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_class_discounts_test.sql"
"${PSQL[@]}" -f "$HERE/20_client_discount_follows_email_test.sql"
