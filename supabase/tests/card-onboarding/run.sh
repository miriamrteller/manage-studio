#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks card accounts: who may open one
# (paid plans and the platform owner's picks), turning cards on, and what happens when a plan
# ends.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/card-onboarding/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="card_onboarding_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_card_onboarding_test.sql"
