#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+ and
# checks the AI assistant links: only studio admins make and switch off their own studio's links,
# the key hash never reaches the browser, and reads are counted and capped per studio.
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/agent-links/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="agent_links_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_agent_links_test.sql"
