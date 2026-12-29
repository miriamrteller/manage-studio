#!/usr/bin/env bash
# Cancel an active enrolment (…_cancel_active_engagement.sql): a tenant admin
# cancels an ACTIVE enrolment and its monthly plan stops (billing schedule
# cancelled), audited; other statuses, other studios and non-admins are
# refused. Applies the FULL migration chain to a throwaway database on a local
# Postgres 15+ (reusing the client-portal stubs).
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/cancel-active/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="cancel_active_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_cancel_active_test.sql"
