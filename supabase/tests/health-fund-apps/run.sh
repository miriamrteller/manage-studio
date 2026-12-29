#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks health fund
# bookings on the register: off by default, who can add them, the class must run,
# take back, mark paid, and the "Sports or fitness" business answer.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/health-fund-apps/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="health_fund_apps_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_health_fund_apps_test.sql"
