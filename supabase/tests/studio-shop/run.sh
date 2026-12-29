#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks the studio shop catalogue:
# only the studio admin adds, changes or deletes items; sizes keep their order and stock;
# pictures must be in the studio's own folder.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/studio-shop/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="studio_shop_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_studio_shop_test.sql"
