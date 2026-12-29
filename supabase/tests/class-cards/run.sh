#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks class cards: the studio's
# switch, who can use a card, classes left, cancelling, class size, sharing, expiry and
# the one-time extension, giving a class back.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/class-cards/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="class_cards_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_class_cards_test.sql"
