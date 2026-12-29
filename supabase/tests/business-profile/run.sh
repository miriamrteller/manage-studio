#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks the business profile: which
# features each profile switches on, the audited setter, and that money never reads features.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/business-profile/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="business_profile_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_business_profile_test.sql"
