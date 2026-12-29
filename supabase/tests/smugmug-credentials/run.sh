#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks the SmugMug key functions:
# admins save keys (encrypted), connect and disconnect; only the service role can read them.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/smugmug-credentials/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="smugmug_creds_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_smugmug_credentials_test.sql"
