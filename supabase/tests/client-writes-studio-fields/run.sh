#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks that a client's own write straight to
# the API can't set what only the studio or the server decides (own prices, plans, payment state,
# times, someone else's billing account or signed form, the signed-form date), while the studio's
# admin, the server and the app's own database functions still can, and nothing is refused.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/client-writes-studio-fields/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="client_writes_studio_fields_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_client_writes_studio_fields_test.sql"
"${PSQL[@]}" -f "$HERE/30_typed_email_and_whatsapp_test.sql"
"${PSQL[@]}" -f "$HERE/40_age_status_term_test.sql"
"${PSQL[@]}" -f "$HERE/50_age_lookup_and_confirmed_emails_test.sql"
echo "Client writes keep studio fields: all checks passed"
