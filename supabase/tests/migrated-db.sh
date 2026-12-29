#!/usr/bin/env bash
# Makes a fresh database with the stub schema and the FULL migration chain in it.
#
#   bash supabase/tests/migrated-db.sh <name>
#
# The chain is applied once and copied for every suite: replaying it 57 times took nine tenths of
# the time of CI's sql-tests, which grew with every migration until a slow machine passed its limit.
# The copy is only used while the migrations and the stub are, byte for byte, the ones it was made of.
set -euo pipefail
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"

NEW="$1"
TESTS="$(cd "$(dirname "$0")" && pwd)"
STUB="$TESTS/client-portal/00_stub_schema.sql"
FILES=("$STUB" "$TESTS"/../migrations/*.sql)
[ -f "${FILES[1]}" ] || { echo "No migrations found" >&2; exit 1; }
MADE_OF="$(for f in "${FILES[@]}"; do basename "$f"; cat "$f"; done | sha256sum | cut -c1-16)"
WHOLE="migrated_$MADE_OF"

if [ "$(psql -X -d postgres -tAc "select count(*) from pg_database where datname = '$WHOLE'")" = 0 ]; then
  # Under another name until it is whole, so a chain that fails halfway is never copied.
  PART="${WHOLE}_$$"
  createdb "$PART"
  trap 'dropdb --if-exists "$PART" >/dev/null 2>&1 || true' EXIT
  for f in "${FILES[@]}"; do
    # pg_cron and pg_net are stubbed in 00_stub_schema.sql.
    sed -E '/CREATE EXTENSION IF NOT EXISTS (pg_cron|pg_net)/d' "$f" |
      psql -X -q -v ON_ERROR_STOP=1 -d "$PART" >/dev/null || { echo "Failed: $(basename "$f")" >&2; exit 1; }
  done
  psql -X -q -d postgres -c "alter database \"$PART\" rename to \"$WHOLE\""
  # Copies of older chains, on a machine that runs these again and again.
  for old in $(psql -X -d postgres -tAc "select datname from pg_database where datname ~ '^migrated_[0-9a-f]{16}\$' and datname <> '$WHOLE'"); do
    dropdb --if-exists "$old" 2>/dev/null || true
  done
fi

createdb --template="$WHOLE" "$NEW"
