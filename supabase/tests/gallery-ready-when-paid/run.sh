#!/usr/bin/env bash
# Gallery ready email for clients who paid in full (…_gallery_ready_when_paid.sql):
# a gallery the client can see because everything is paid is marked shared and
# its gallery-ready email is due; a hidden or unpaid gallery is not. Full migration
# chain on a local Postgres 15+ (reusing the client-portal stubs).
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/gallery-ready-when-paid/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="gallery_ready_when_paid_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_gallery_ready_when_paid_test.sql"
