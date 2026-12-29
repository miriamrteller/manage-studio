#!/usr/bin/env bash
# Applies the FULL migration chain to a throwaway database on a local Postgres 15+ and
# checks the platform owner emails: the guard and the sign-up trigger read
# platform_owner_emails, both addresses work, a login-email change syncs the profile
# (so the owner is never locked out), and no client role can read or call any of it.
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/owner-emails/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PORTAL="$ROOT/supabase/tests/client-portal"
DB="owner_emails_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$PORTAL/10_seed.sql"
"${PSQL[@]}" -f "$HERE/20_owner_emails_test.sql"
