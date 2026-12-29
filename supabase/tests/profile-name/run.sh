#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+ and
# checks that get_my_profile() returns the signed-in person's own name.
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/profile-name/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="profile_name_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
cat "$HERE/20_profile_name_test.sql" | "${PSQL[@]}"
echo "profile name: all checks passed"
