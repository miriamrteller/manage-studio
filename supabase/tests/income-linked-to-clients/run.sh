#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+ and
# checks that old income rows link to the one client who fits (bug: imported income never
# reached the client, 24 Dec 2026).
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/income-linked-to-clients/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="income_linked_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_income_linked_to_clients_test.sql"
"${PSQL[@]}" -f "$HERE/20_client_known_names_test.sql"
