#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local
# Postgres 15+ (reusing the client-portal stubs and seed) and checks who the
# admin email blast reaches when ONE account is hand-picked
# (resolve_notification_blast_recipients / preview_notification_blast_recipients).
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/notification-blast/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="notification_blast_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_notification_blast_test.sql"
"${PSQL[@]}" -f "$HERE/30_everyone_test.sql"
