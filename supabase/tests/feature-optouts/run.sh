#!/usr/bin/env bash
# Replays the full migration chain into a scratch DB and checks studio feature opt-outs: what a studio can switch off,
# who may, the audit, and that opt-outs come last in get_tenant_features.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/feature-optouts/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="feature_optouts_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_feature_optouts_test.sql"

