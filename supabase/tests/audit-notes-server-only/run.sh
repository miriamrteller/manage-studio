#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks that a signed-in person (a studio's
# client or its admin) can add only the audit notes the app writes for them, as themselves. The
# server decides things from the other notes (payment answers, late payments, links sent).
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/audit-notes-server-only/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="audit_notes_server_only_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_audit_notes_server_only_test.sql"
echo "Audit notes: server only, all checks passed"
