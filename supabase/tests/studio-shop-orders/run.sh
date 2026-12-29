#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks families' shop orders:
# cart and prices, stock held and given back, paying, ready and collected, who sees what.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/studio-shop-orders/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="studio_shop_orders_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_studio_shop_orders_test.sql"
