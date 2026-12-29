#!/usr/bin/env bash
# Everything needed to rebuild the database, as plain files in the current folder.
# Used by backup-prod-to-r2.sh (which encrypts and uploads them) and by the CI
# rehearsal (scripts/restore/rehearse.sh), so what is tested is what runs.
#
#   schema.sql       our schemas: tables, functions, rules, privileges
#   data.sql         every row, sign-in accounts and the list of stored files included
#   migrations.csv   migration history (`supabase db dump` leaves it out)
#   custom.sql       our policies and triggers on auth and storage tables
#   cron.sql         the pg_cron timers
#   structure.txt    what the structure looked like, to compare after a restore
#
# `supabase db dump` leaves out everything defined inside the schemas Supabase
# maintains, and a restore does not say so. That is what the last three are for:
# https://supabase.com/docs/guides/self-hosting/restore-from-platform
#
# Env: DB_URL. Exit 1: no usable dump. Exit 3: the dump is there, but one of the
# last three files is not, and the caller must say so.
set -euo pipefail
: "${DB_URL:?}"
here="$(cd "$(dirname "$0")" && pwd)"
PSQL=(psql -X -q -tA -v ON_ERROR_STOP=1 "$DB_URL")

supabase db dump --db-url "$DB_URL" -f schema.sql
# The vector tables belong to Supabase Storage: a new project refuses writes to
# them, which stopped the restore before the list of stored files.
supabase db dump --db-url "$DB_URL" --data-only --use-copy \
  -x storage.buckets_vectors -x storage.vector_indexes -f data.sql
test -s schema.sql && test -s data.sql
"${PSQL[@]}" -c \
  "\\copy (SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version) TO 'migrations.csv' CSV HEADER"
test -s migrations.csv

extras() {
  supabase db dump --db-url "$DB_URL" --schema auth,storage -f auth_storage.sql || return 1
  # Paragraphs that create a policy, or a trigger that calls one of our functions.
  awk -v RS= '
    /^CREATE (POLICY|OR REPLACE TRIGGER|CONSTRAINT TRIGGER) / &&
    !/EXECUTE FUNCTION "(auth|storage)"\./ { print $0 "\n" }
  ' auth_storage.sql > custom.sql || return 1
  rm -f auth_storage.sql
  "${PSQL[@]}" -o cron.sql -c "
    SELECT format(
      CASE WHEN active THEN 'SELECT %s;' ELSE 'SELECT cron.alter_job(%s, active := false);' END,
      CASE WHEN jobname IS NULL THEN format('cron.schedule(%L, %L)', schedule, command)
           ELSE format('cron.schedule(%L, %L, %L)', jobname, schedule, command) END)
    FROM cron.job ORDER BY jobid" || return 1
  "${PSQL[@]}" -o structure.txt -f "$here/../restore/structure.sql" || return 1
  test -s custom.sql && test -s cron.sql && test -s structure.txt
}
extras || { echo "::warning::The database dump is complete, but its policies, timers or structure list are not."; exit 3; }
