#!/usr/bin/env bash
# Puts an unpacked backup into an EMPTY Supabase project, then checks that nothing
# is missing. Steps and warnings: docs/deployment/BACKUP-RESTORE-RUNBOOK.md
#
#   scripts/restore/restore.sh <unpacked backup folder> <database url>
#
# It never starts the timers (cron.sql): they send emails and take monthly payments the
# moment they exist, and until step 6 of the runbook they call the old project.
#
# Exit 0: everything is back. 1: it is not, and the lines above say what. 4: restored, but
# the backup has no structure list to compare with.
set -euo pipefail
[ $# -eq 2 ] || { echo "usage: restore.sh <unpacked backup folder> <database url>"; exit 1; }
dir="$(cd "$1" && pwd)"
url="$2"
here="$(cd "$(dirname "$0")" && pwd)"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 "$url")
cd "$dir"
for f in schema.sql data.sql migrations.csv; do test -s "$f" || { echo "Missing $f in the backup"; exit 1; }; done

no_timers="DO \$\$ BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF EXISTS (SELECT FROM cron.job) THEN
      RAISE EXCEPTION 'This project has timers. Restore only into an empty project.';
    END IF;
  END IF; END \$\$"
"${PSQL[@]}" -c "DO \$\$ BEGIN
  IF EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname IN ('public', 'private') AND c.relkind IN ('r', 'p', 'v', 'm', 'S'))
     OR EXISTS (SELECT FROM auth.users) OR EXISTS (SELECT FROM storage.objects) THEN
    RAISE EXCEPTION 'This project is in use. Restore only into an empty project.';
  END IF; END \$\$" -c "$no_timers"

# All of it or none of it. A new project's default privileges are wider than ours and
# would stay on every restored table and function, so they are cleared first; schema.sql
# then sets our own.
echo "== structure and rows"
parts=(-c "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role"
       -c "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role"
       -c "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role"
       -f schema.sql -c "SET session_replication_role = replica" -f data.sql -c "$no_timers")
[ ! -s custom.sql ] || parts+=(-f custom.sql)
"${PSQL[@]}" --single-transaction "${parts[@]}" > /dev/null

echo "== migration history"
"${PSQL[@]}" -c "CREATE SCHEMA IF NOT EXISTS supabase_migrations" \
  -c "CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[], name text)" \
  -c "\\copy supabase_migrations.schema_migrations (version, name) FROM 'migrations.csv' CSV HEADER"

echo "== is anything missing?"
# Rows: what data.sql holds for each table, against what the database now has.
awk '/^COPY "/ { t = $2; n = 0; inside = 1; next }
     inside && $0 == "\\." { print t " " n; inside = 0; next }
     inside { n++ }' data.sql | sort > backup-rows.txt
"${PSQL[@]}" -tA -o restored-rows.txt <<'SQL'
SELECT format('"%s"."%s" %s', n.nspname, c.relname,
              (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %s', c.oid::regclass), false, true, '')))[1])
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'r' AND n.nspname NOT LIKE 'pg\_%' AND n.nspname <> 'information_schema'
  AND has_schema_privilege(n.oid, 'USAGE') AND has_table_privilege(c.oid, 'SELECT')
SQL
LC_ALL=C sort -o backup-rows.txt backup-rows.txt
LC_ALL=C sort -o restored-rows.txt restored-rows.txt
short="$(LC_ALL=C comm -23 backup-rows.txt restored-rows.txt)"
if [ -n "$short" ]; then
  echo "These tables do not have the rows the backup holds:"
  echo "$short"
  exit 1
fi
echo "Rows: the same in $(wc -l < backup-rows.txt | tr -d ' ') tables."

if [ ! -s structure.txt ]; then
  echo "No structure.txt, so nothing to compare the structure with. See the runbook, Older backups."
  exit 4
fi
"${PSQL[@]}" -tA -o restored-structure.txt -f "$here/structure.sql"
grep -v '^timer|' structure.txt > expected-structure.txt
if ! diff expected-structure.txt restored-structure.txt > structure.diff; then
  echo "NOT the same as when the backup was made (< backup, > restored):"
  head -40 structure.diff
  exit 1
fi
echo "Structure: the same in $(wc -l < expected-structure.txt | tr -d ' ') checks."
echo "Timers left out: $(grep -c '^timer|' structure.txt || true). The runbook says when to start them."
echo "Same as when the backup was made."
