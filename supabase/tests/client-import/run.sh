#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+ and
# checks the client import: photographer clients, families with students, adults,
# duplicates by email and phone skipped, matches for the screen, studio privacy,
# past shoots (one per client, never twice, no emails).
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/client-import/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="client_import_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
cat "$HERE/10_client_import_test.sql" "$HERE/20_name_batch_test.sql" "$HERE/30_own_columns_test.sql" "$HERE/40_undo_and_separate_test.sql" "$HERE/50_delete_with_parent_test.sql" | "${PSQL[@]}"
