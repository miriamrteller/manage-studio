#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks "Change login email": the
# pre-send check (taken / reserved / same / ok) and the confirmed change (profile copy, the
# business email following when asked, platform-owner addresses refused).
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/login-email/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="login_email_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_login_email_test.sql"
