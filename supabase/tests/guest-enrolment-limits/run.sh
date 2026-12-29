#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+ and
# checks the guest enrolment limits: each connection gets a set number of email checks
# and new families an hour per studio, other connections and studios are not affected.
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/guest-enrolment-limits/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="guest_enrolment_limits_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_guest_enrolment_limits_test.sql"
