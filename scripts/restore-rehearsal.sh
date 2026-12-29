#!/usr/bin/env bash
# Restore rehearsal: proves a backup can be opened and put back with nothing missing.
# Restores into a THROWAWAY local Supabase project, never into a hosted one.
#
#   scripts/restore-rehearsal.sh <backup.tar.gz.gpg>
#       a real backup. Needs the backup PRIVATE key imported (from the password
#       manager: gpg --import backup-private-key.asc). It holds every studio's
#       personal data, so run it only on your own computer.
#   scripts/restore-rehearsal.sh --made-up-data <database url>
#       what CI runs: backs up a local database of made-up data with the same
#       script as the real backup, encrypts it with a throwaway key, restores it.
#
# Needs: Docker, gpg, psql, jq and the Supabase CLI (`pnpm exec bash scripts/…` finds
# the repo's own). Everything it makes is deleted on exit.
set -euo pipefail
usage="usage: restore-rehearsal.sh <backup.tar.gz.gpg> | --made-up-data <database url>"
first="${1:?$usage}"
root="$(cd "$(dirname "$0")/.." && pwd)"
# Below 32768, so no outgoing connection can hold one (see .github/actions/supabase-start).
port=15322
target="postgresql://postgres:postgres@127.0.0.1:$port/postgres"
export SUPABASE_TELEMETRY_DISABLED=1
work="$(mktemp -d)"
cleanup() {
  (cd "$work/project" 2>/dev/null && supabase stop --no-backup >/dev/null 2>&1) || true
  [ -z "${GNUPGHOME:-}" ] || [ "$GNUPGHOME" != "$work/key" ] || gpgconf --kill gpg-agent 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT
mkdir -p "$work/project/supabase" "$work/backup"

if [ "$first" = "--made-up-data" ]; then
  source_url="${2:?$usage}"
  case "$source_url" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Made-up data comes from a local database only."; exit 1 ;; esac
  echo "== back up the made-up data"
  mkdir -m 700 "$work/key" "$work/dump"
  export GNUPGHOME="$work/key"
  gpg --batch --quiet --passphrase '' --quick-gen-key rehearsal@example.test default default never
  cd "$work/dump"
  DB_URL="$source_url" bash "$root/scripts/ci/backup-dump.sh" 2>"$work/dump.log" || { cat "$work/dump.log"; exit 1; }
  jq -n --arg s "$(sha256sum schema.sql | cut -d' ' -f1)" --arg d "$(sha256sum data.sql | cut -d' ' -f1)" \
    --argjson m "$(psql -X "$source_url" -tAc 'SELECT count(*) FROM supabase_migrations.schema_migrations')" \
    '{created_utc: "made up", main_sha: "0000000", migrations: $m, schema_sha256: $s, data_sha256: $d}' > manifest.json
  tar cz ./* | gpg --batch --quiet --trust-model always -r rehearsal@example.test -o "$work/made-up.tar.gz.gpg" -e
  first="$work/made-up.tar.gz.gpg"
else
  first="$(cd "$(dirname "$first")" && pwd)/$(basename "$first")"
fi

echo "== decrypt"
gpg --batch --quiet -d "$first" | tar xz -C "$work/backup"
cd "$work/backup"
[[ "$(sha256sum schema.sql | cut -d' ' -f1)" == "$(jq -r .schema_sha256 manifest.json)" ]] || { echo "schema.sql checksum mismatch"; exit 1; }
[[ "$(sha256sum data.sql   | cut -d' ' -f1)" == "$(jq -r .data_sha256 manifest.json)"   ]] || { echo "data.sql checksum mismatch"; exit 1; }
echo "ok ($(jq -r '.created_utc + ", version " + .main_sha[0:7] + ", " + (.migrations|tostring) + " migrations"' manifest.json))"

echo "== an empty Supabase project"
cat > "$work/project/supabase/config.toml" <<TOML
project_id = "restore-rehearsal"
[api]
port = 15321
[db]
port = $port
shadow_port = 15320
major_version = 17
TOML
(cd "$work/project" && supabase start -x kong,postgrest,postgres-meta,studio,imgproxy,vector,logflare,supavisor,realtime,edge-runtime,mailpit) \
  > "$work/start.log" 2>&1 || { tail -20 "$work/start.log"; exit 1; }

# Timers stay out: they would send emails and take payments.
bash "$root/scripts/restore/restore.sh" "$work/backup" "$target"

echo "== rows"
got=$(psql -X "$target" -tAc 'SELECT count(*) FROM supabase_migrations.schema_migrations')
[[ "$got" == "$(jq -r .migrations manifest.json)" ]] || { echo "migration count $got is not the manifest's"; exit 1; }
rows="SELECT c.oid::regclass || ' ' || (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM ' || c.oid::regclass, false, true, '')))[1]
  FROM pg_class c WHERE c.relkind = 'r' AND (c.relnamespace::regnamespace::text IN ('public', 'private')
    OR c.oid::regclass::text IN ('auth.users', 'auth.identities', 'storage.buckets', 'storage.objects')) ORDER BY 1"
psql -X "$target" -tAc "$rows" > "$work/restored-rows.txt"
if [ -n "${source_url:-}" ]; then
  psql -X "$source_url" -tAc "$rows" > "$work/source-rows.txt"
  diff "$work/source-rows.txt" "$work/restored-rows.txt" || { echo "Row counts differ (< before, > restored)"; exit 1; }
fi
echo "$(wc -l < "$work/restored-rows.txt" | tr -d ' ') tables, $(awk '{n+=$NF} END {print n}' "$work/restored-rows.txt") rows, $(awk '$1=="auth.users"{print $2}' "$work/restored-rows.txt") sign-in accounts"
echo "RESTORE REHEARSAL PASSED"
