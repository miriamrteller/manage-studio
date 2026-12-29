#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks the photo shop: opt-in flag,
# prefill, who can see what, pricing, one purchase per photo, and orders following payments.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/photo-shop/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="photo_shop_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_photo_shop_test.sql"
"${PSQL[@]}" -v carts="$(cat "$HERE/carts.json")" -f "$HERE/30_photo_cart_same_as_client_test.sql"
