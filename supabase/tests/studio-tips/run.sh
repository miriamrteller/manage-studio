#!/usr/bin/env bash
# On a fresh database with every migration: checks the emails to studios (who gets them,
# who may see and change them) and find_lead_by_phone.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/studio-tips/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="studio_tips_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_studio_tips_test.sql"
