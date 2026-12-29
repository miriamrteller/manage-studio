#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks part payments on a payment due:
# the request is paid for what came in, the rest is a new payment due, once only.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/job-part-payments/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="job_part_payments_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_job_part_payments_test.sql"
