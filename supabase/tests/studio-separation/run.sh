#!/usr/bin/env bash
# Studios never mix (CLAUDE.md, "Always", rule 1). Applies the FULL migration chain to a
# throwaway database, puts rows for several studios in EVERY table that has a studio id, and
# checks that studio A's admin, a client of studio A and a visitor can't read, change, delete
# or add anything of another studio, in the tables or the file stores. A new table or file store
# is covered the day it is added.
#
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/studio-separation/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="studio_separation_test_$$"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT

"${PSQL[@]}" -f "$ROOT/supabase/tests/client-portal/00_stub_schema.sql"
# As on a hosted Supabase project: a new table can be used by everyone who gets past row
# security, unless its migration takes that away. So row security itself is what is tested.
"${PSQL[@]}" -c "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role"
for f in "$ROOT"/supabase/migrations/*.sql; do
  sed -E '/CREATE EXTENSION IF NOT EXISTS (pg_cron|pg_net)/d' "$f" | PGOPTIONS='-c client_min_messages=warning' "${PSQL[@]}" >/dev/null
done
"${PSQL[@]}" -f "$HERE/10_fill_every_table.sql"
"${PSQL[@]}" -f "$HERE/20_studio_separation_test.sql"

# The check must be able to fail: open one table, then one file store, and it has to notice.
must_notice() { # what, the rule that opens it, how to take it away again
  "${PSQL[@]}" -c "$2"
  if "${PSQL[@]}" -f "$HERE/20_studio_separation_test.sql" >/dev/null 2>&1; then
    echo "FAIL: $1 opened to every studio was not noticed"
    exit 1
  fi
  "${PSQL[@]}" -c "$3"
}
must_notice "a table" "CREATE POLICY opened ON public.leads FOR SELECT USING (true)" "DROP POLICY opened ON public.leads"
must_notice "adding to a table" "CREATE POLICY opened ON public.leads FOR INSERT WITH CHECK (true)" "DROP POLICY opened ON public.leads"
must_notice "a file store" "CREATE POLICY opened ON storage.objects FOR SELECT USING (bucket_id = 'expense-receipts')" "DROP POLICY opened ON storage.objects"
must_notice "a new table with no studio id" "CREATE TABLE public.opened (id INT)" "DROP TABLE public.opened"
echo "Studios never mix: all checks passed"
