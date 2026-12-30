#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks the YPay document
# type: it starts from business status when a studio moves to YPay, then only the owner changes it.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/ypay-document-type/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="ypay_doc_type_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_ypay_document_type_test.sql"
