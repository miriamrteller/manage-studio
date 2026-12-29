#!/usr/bin/env bash
# Puts an unpacked backup into an EMPTY Supabase project, then checks that nothing
# is missing. Steps and warnings: docs/deployment/BACKUP-RESTORE-RUNBOOK.md
#
#   scripts/restore/restore.sh <unpacked backup folder> <database url> [--start-timers]
#
# The timers send emails and take monthly payments, and they start the moment they
# exist. So they are left out unless --start-timers is given: only for the project
# that takes over, never for a scratch copy.
set -euo pipefail
dir="$(cd "${1:?usage: restore.sh <folder> <database url> [--start-timers]}" && pwd)"
url="${2:?database url}"
timers="${3:-}"
here="$(cd "$(dirname "$0")" && pwd)"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 "$url")
cd "$dir"
for f in schema.sql data.sql migrations.csv; do test -s "$f" || { echo "Missing $f in the backup"; exit 1; }; done

tables="$("${PSQL[@]}" -tAc "SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'")"
[ "$tables" = "0" ] || { echo "This database already has $tables tables. Restore only into an empty project."; exit 1; }

# All of it or none of it. A new project's default privileges are wider than ours and
# would stay on every restored table and function, so they are cleared first; schema.sql
# then sets our own.
echo "== structure and rows"
parts=(-c "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role"
       -c "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role"
       -c "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role"
       -f schema.sql -c "SET session_replication_role = replica" -f data.sql)
[ ! -s custom.sql ] || parts+=(-f custom.sql)
"${PSQL[@]}" --single-transaction "${parts[@]}" > /dev/null

echo "== migration history"
"${PSQL[@]}" -c "CREATE SCHEMA IF NOT EXISTS supabase_migrations" \
  -c "CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[], name text)" \
  -c "\\copy supabase_migrations.schema_migrations (version, name) FROM 'migrations.csv' CSV HEADER"

if [ "$timers" = "--start-timers" ]; then
  echo "== timers"
  "${PSQL[@]}" -f cron.sql > /dev/null
fi

echo "== is anything missing?"
if [ ! -s structure.txt ]; then
  echo "This backup is from before 30 December 2026 and has no structure list, policies on"
  echo "sign-ins and files, or timers. Add them as the runbook says (Older backups)."
  exit 4
fi
"${PSQL[@]}" -tA -o restored-structure.txt -f "$here/structure.sql"
want=structure.txt
if [ "$timers" != "--start-timers" ]; then
  grep -v '^timer|' structure.txt > expected-structure.txt
  want=expected-structure.txt
  echo "Timers left out: $(grep -c '^timer|' structure.txt). Add them with cron.sql when this project takes over."
fi
if ! diff "$want" restored-structure.txt > structure.diff; then
  echo "NOT the same as when the backup was made (< backup, > restored):"
  head -40 structure.diff
  exit 1
fi
echo "Same as when the backup was made: $(wc -l < "$want" | tr -d ' ') checks."
