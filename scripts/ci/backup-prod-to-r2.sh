#!/usr/bin/env bash
# Encrypted pg_dump of the PROD database to Cloudflare R2.
# Shared by backup-prod.yml (nightly) and deploy-prod.yml (fresh backup right
# before every prod deploy). Restore: docs/deployment/BACKUP-RESTORE-RUNBOOK.md
#
# Env: DB_URL, R2_ACCOUNT_ID, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY,
#      GPG_RECIPIENT, BUCKET, PREFIX (nightly | predeploy), GITHUB_SHA
# Writes: the object key to $GITHUB_OUTPUT as `key` when that is set.
set -euo pipefail
: "${DB_URL:?}" "${R2_ACCOUNT_ID:?}" "${GPG_RECIPIENT:?}" "${BUCKET:?}"
PREFIX="${PREFIX:-nightly}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
SHA="${GITHUB_SHA:-$(git -C "$root" rev-parse HEAD)}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"

# Exit 3 means the dump itself is complete but its policies, timers or structure list
# are not. Keep what there is, then say so at the end.
partial=0
bash "$root/scripts/ci/backup-dump.sh" || { [ $? -eq 3 ] && partial=1 || exit 1; }

MIGRATIONS=$(psql "$DB_URL" -tAc "SELECT count(*) FROM supabase_migrations.schema_migrations")
STAMP=$(date -u +%Y-%m-%dT%H:%M:%SZ)
jq -n \
  --arg stamp "$STAMP" --arg sha "$SHA" --arg kind "$PREFIX" \
  --arg migrations "$MIGRATIONS" --argjson complete "$([ "$partial" = 0 ] && echo true || echo false)" \
  --arg schema_sha256 "$(sha256sum schema.sql | cut -d' ' -f1)" \
  --arg data_sha256 "$(sha256sum data.sql | cut -d' ' -f1)" \
  '{created_utc:$stamp, main_sha:$sha, kind:$kind, migrations:($migrations|tonumber), complete:$complete,
    schema_sha256:$schema_sha256, data_sha256:$data_sha256,
    project_ref:"oogxajjanbyqhljxcmql"}' > manifest.json
cat manifest.json

gpg --batch --import "$root/.github/backup-encryption-public-key.asc"
files=(schema.sql data.sql migrations.csv manifest.json)
for f in custom.sql cron.sql structure.txt; do [ ! -s "$f" ] || files+=("$f"); done
tar czf backup.tar.gz "${files[@]}"
gpg --batch --yes --trust-model always -r "$GPG_RECIPIENT" -o backup.tar.gz.gpg -e backup.tar.gz
find . -maxdepth 1 -type f \( -name "*.sql" -o -name "*.csv" -o -name "*.txt" -o -name backup.tar.gz \) -exec shred -u {} +

ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
DAY=$(date -u +%F)
case "$PREFIX" in
  predeploy) KEY="predeploy/$(date -u +%Y-%m-%dT%H%MZ)_${SHA::7}" ;;
  # The time too: a second run on the same day never replaces the first.
  *)         KEY="${PREFIX}/$(date -u +%Y-%m-%dT%H%MZ)_${SHA::7}" ;;
esac
aws s3 cp backup.tar.gz.gpg "s3://${BUCKET}/${KEY}.tar.gz.gpg" --endpoint-url "$ENDPOINT"
aws s3 cp manifest.json    "s3://${BUCKET}/${KEY}.manifest.json" --endpoint-url "$ENDPOINT"
if [[ "$PREFIX" == nightly && "$(date -u +%d)" == "01" ]]; then
  aws s3 cp "s3://${BUCKET}/${KEY}.tar.gz.gpg"    "s3://${BUCKET}/monthly/${DAY}_${SHA::7}.tar.gz.gpg"    --endpoint-url "$ENDPOINT"
  aws s3 cp "s3://${BUCKET}/${KEY}.manifest.json" "s3://${BUCKET}/monthly/${DAY}_${SHA::7}.manifest.json" --endpoint-url "$ENDPOINT"
fi
echo "Uploaded ${KEY}.tar.gz.gpg"
[[ -n "${GITHUB_OUTPUT:-}" ]] && echo "key=${KEY}" >> "$GITHUB_OUTPUT"
# "complete" in the manifest says so too. A release goes on with the dump; the nightly
# run fails, so that it gets fixed.
if [ "$partial" = 1 ]; then
  echo "::warning::Not finished. See BACKUP-RESTORE-RUNBOOK.md (Monitoring)."
  [ "$PREFIX" != nightly ] || exit 1
fi
exit 0
