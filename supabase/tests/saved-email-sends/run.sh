#!/usr/bin/env bash
# On a fresh database with every migration: checks the sending of saved emails (who may get one,
# once each, the daily limit, stopping).
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/saved-email-sends/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="saved_email_sends_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_saved_email_sends_test.sql"
