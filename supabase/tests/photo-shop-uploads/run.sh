#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks photo shop uploads:
# registering previews opens the shop, only the studio admin can add or remove them,
# bought photos stay, and new shops start on uploads.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/photo-shop-uploads/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="photo_shop_uploads_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_photo_shop_uploads_test.sql"
