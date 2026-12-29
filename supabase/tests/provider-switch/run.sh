#!/usr/bin/env bash
# Payment provider switching (…_block_payment_provider_switch.sql, loosened by
# …_provider_switch_until_first_payment.sql): before its first real payment a
# studio may change provider freely; after it, only pay at the studio (no
# documents) to Grow, YPay or Invoice4U. Also: a YPay / Invoice4U studio cannot
# make a class monthly. Applies the FULL migration chain to a throwaway database
# on a local Postgres 15+ (reusing the client-portal stubs).
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/provider-switch/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="provider_switch_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
bash "$ROOT/supabase/tests/migrated-db.sh" "$DB"
"${PSQL[@]}" -f "$HERE/10_provider_switch_test.sql"
