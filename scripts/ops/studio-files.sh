#!/usr/bin/env bash
# The files of a studio that is about to be deleted (owner, 31 Dec 2026; rule:
# packages/shared/src/studioDeletion.ts). Run daily by .github/workflows/studio-files.yml, because
# an Edge Function has only 2 s of CPU.
#
# For each studio the daily job asked for (private.studio_files_wanted):
#   1. everything it keeps (private.studio_full_export) and every file it uploaded;
#   2. a ZIP for the studio, locked with a password (AES-256), into the private bucket studio-files;
#   3. one copy for OpalSwift, encrypted to the backup key (.github/backup-encryption-public-key.asc,
#      whose private half is only in the password manager), into the private bucket studio-copies;
#   4. the proof: every file's name, size and fingerprint (private.studio_files_save).
# Then it deletes the files whose link has ended and the copies past their 13 months.
#
# The copy is "checked" when it is encrypted to the backup key's own subkey, and a test copy made
# the same way with a throwaway key opened and passed `unzip -t` on this run.
#
# The repo and its logs are public: this prints counts and steps only, never a studio's name,
# address, file name or password.
#
# Needs: DB_URL, SUPABASE_URL, SERVICE_KEY; psql, curl, jq, zip, unzip, 7z, gpg, sha256sum.
# GPG_RECIPIENT (fingerprint) and GPG_KEY_FILE may be set for a test with another key.
set -euo pipefail

: "${DB_URL:?}" "${SUPABASE_URL:?}" "${SERVICE_KEY:?}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
GPG_RECIPIENT="${GPG_RECIPIENT:-78851A6D0ECC930F318E33E69199DE35E6163A41}"
GPG_KEY_FILE="${GPG_KEY_FILE:-$ROOT/.github/backup-encryption-public-key.asc}"
SUPABASE_URL="${SUPABASE_URL%/}"
MAX_UPLOAD_BYTES=$((45 * 1024 * 1024))

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export GNUPGHOME="$WORK/gnupg"
mkdir -m 700 "$GNUPGHOME"
psql_q() { psql "$DB_URL" -X -q -tA -v ON_ERROR_STOP=1 "$@"; }
curl_s() { curl -sS --fail --max-time 120 --retry 2 -H "Authorization: Bearer $SERVICE_KEY" -H "apikey: $SERVICE_KEY" "$@"; }
uri_path() { jq -rn --arg p "$1" '$p | split("/") | map(@uri) | join("/")'; }

gpg --batch --quiet --import "$GPG_KEY_FILE"
# The subkeys a copy may be encrypted to (an encryption subkey of the backup key).
mapfile -t SUBKEYS < <(gpg --batch --with-colons --list-keys "$GPG_RECIPIENT" | awk -F: '$1=="sub" || $1=="pub" {print $5}')
[ "${#SUBKEYS[@]}" -gt 0 ] || { echo "::error::The backup key could not be read."; exit 1; }

# A copy made the same way opens: throwaway key, encrypt, decrypt, test the ZIP.
self_test() {
  local home="$WORK/selftest" ; mkdir -m 700 "$home"
  GNUPGHOME="$home" gpg --batch --quiet --passphrase '' --quick-gen-key "copy test <test@example.invalid>" default default never 2>/dev/null
  mkdir -p "$WORK/st/in" && echo '{"test":true}' > "$WORK/st/in/data.json"
  (cd "$WORK/st/in" && zip -qr -9 ../plain.zip .)
  GNUPGHOME="$home" gpg --batch --quiet --trust-model always -r "test@example.invalid" -o "$WORK/st/copy.gpg" -e "$WORK/st/plain.zip"
  GNUPGHOME="$home" gpg --batch --quiet --pinentry-mode loopback --passphrase '' -o "$WORK/st/back.zip" -d "$WORK/st/copy.gpg" 2>/dev/null
  unzip -tq "$WORK/st/back.zip" >/dev/null && cmp -s "$WORK/st/plain.zip" "$WORK/st/back.zip"
}
COPY_TEST_OK=false
if self_test; then COPY_TEST_OK=true; else echo "::warning::The test copy did not open: no copy is marked checked on this run."; fi

make_files() {
  local tenant="$1" kind="$2" stopped="$3" ends="$4"
  local dir="$WORK/$tenant" id
  [[ "$tenant" =~ ^[0-9a-f-]{36}$ ]] || { echo "::warning::Bad studio id skipped."; return 1; }
  id="$(cat /proc/sys/kernel/random/uuid)"
  mkdir -p "$dir/out/files"
  psql_q -c "SELECT private.studio_full_export('$tenant')" > "$dir/out/data.json"
  local count=0 uploads
  uploads="$(psql_q -F $'\t' -c "SELECT bucket_id, name FROM private.studio_storage_objects('$tenant')")"
  while IFS=$'\t' read -r bucket name; do
    [ -n "$bucket" ] || continue
    # Names the studio chose: never a way out of this studio's folder.
    case "/$name/" in */../*|*/./*) echo "::warning::A file with an unsafe name was not included."; return 1 ;; esac
    mkdir -p "$(dirname "$dir/out/files/$bucket/$name")"
    curl_s -o "$dir/out/files/$bucket/$name" "$SUPABASE_URL/storage/v1/object/$(uri_path "$bucket")/$(uri_path "$name")"
    count=$((count + 1))
  done <<< "$uploads"

  # Every file: name, size, fingerprint.
  (cd "$dir/out" && find . -type f -printf '%P\t%s\n' | sort | while IFS=$'\t' read -r f s; do
     jq -cn --arg name "$f" --argjson bytes "$s" --arg sha256 "$(sha256sum "$f" | cut -d' ' -f1)" '{name:$name,bytes:$bytes,sha256:$sha256}'
   done) | jq -cs '.' > "$dir/manifest.json"

  (cd "$dir/out" && zip -qr -9 "$dir/plain.zip" .)
  gpg --batch --quiet --trust-model always -r "$GPG_RECIPIENT" -o "$dir/copy.zip.gpg" -e "$dir/plain.zip"
  local to checked=false
  # gpg can name the key here but not open the copy (the private half isn't on this machine), so it
  # always ends with an error after listing: only an empty or unknown key id counts as a failure.
  { gpg --batch --list-packets "$dir/copy.zip.gpg" 2>/dev/null || true; } > "$dir/packets"
  to="$(awk '/pubkey enc packet/ && !id {for (i=1;i<=NF;i++) if ($i=="keyid") id=$(i+1)} END {print id}' "$dir/packets")"
  if [ "$COPY_TEST_OK" = true ] && printf '%s\n' "${SUBKEYS[@]}" | grep -qix "$to"; then checked=true; fi

  local password
  # A set amount of random bytes first: "tr | head" ends tr early, which counts as a failed step.
  password="$(head -c 1024 /dev/urandom | tr -dc 'A-HJ-NP-Za-km-z2-9')"
  password="${password:0:20}"
  [ "${#password}" -eq 20 ]
  (cd "$dir/out" && 7z a -tzip -mem=AES256 -mx=9 -bd -bso0 -bsp0 -p"$password" "$dir/studio.zip" . >/dev/null)
  local bytes
  bytes="$(stat -c %s "$dir/studio.zip")"
  if [ "$bytes" -gt "$MAX_UPLOAD_BYTES" ] || [ "$(stat -c %s "$dir/copy.zip.gpg")" -gt "$MAX_UPLOAD_BYTES" ]; then
    echo "::warning::One studio's files are too big to store; it stays held for the platform owner."
    return 1
  fi
  curl_s -X POST -H "Content-Type: application/zip" -H "x-upsert: true" --data-binary "@$dir/studio.zip" \
    "$SUPABASE_URL/storage/v1/object/studio-files/$tenant/$id.zip" >/dev/null
  curl_s -X POST -H "Content-Type: application/octet-stream" -H "x-upsert: true" --data-binary "@$dir/copy.zip.gpg" \
    "$SUPABASE_URL/storage/v1/object/studio-copies/$tenant/$id.zip.gpg" >/dev/null
  # Both are read back and must match byte for byte before anything is saved.
  curl_s -o "$dir/back-studio.zip" "$SUPABASE_URL/storage/v1/object/studio-files/$tenant/$id.zip"
  curl_s -o "$dir/back-copy.gpg" "$SUPABASE_URL/storage/v1/object/studio-copies/$tenant/$id.zip.gpg"
  cmp -s "$dir/studio.zip" "$dir/back-studio.zip"
  cmp -s "$dir/copy.zip.gpg" "$dir/back-copy.gpg"
  printf '%s' "$password" > "$dir/pw"

  # The manifest and the password are read from files inside psql: no length limit, and never
  # on a command line.
  psql_q -v tenant="$tenant" -v kind="$kind" -v stopped="$stopped" -v ends="$ends" -v id="$id" \
    -v bytes="$bytes" -v zsha="$(sha256sum "$dir/studio.zip" | cut -d' ' -f1)" -v csha="$(sha256sum "$dir/copy.zip.gpg" | cut -d' ' -f1)" \
    -v checked="$checked" >/dev/null <<SQL
\\set manifest \`cat '$dir/manifest.json'\`
\\set pw \`cat '$dir/pw'\`
SELECT private.studio_files_save(:'tenant'::uuid, :'kind', :'stopped'::timestamptz, :'tenant' || '/' || :'id' || '.zip',
  :'bytes'::bigint, :'zsha', :'manifest'::jsonb, :'pw', :'tenant' || '/' || :'id' || '.zip.gpg', :'csha', :'checked'::boolean,
  :'ends'::timestamptz);
SQL
  echo "files made for one studio ($count uploaded files, copy checked: $checked)"
  rm -rf "$dir"
}

# Read first: a list that can't be read stops the run, and is never taken as empty.
wanted="$(psql_q -F $'\t' -c "SELECT tenant_id, kind, stopped_at, link_ends_at FROM private.studio_files_wanted()")"
made=0; failed=0
while IFS=$'\t' read -r tenant kind stopped ends; do
  [ -n "$tenant" ] || continue
  # Its own shell with set -e, outside any "if": any failed step stops this studio before its
  # files are saved as made (bash ignores set -e inside a condition).
  set +e
  ( set -eE; trap 'echo "::error::One studio'"'"'s files were not made: a step failed at line $LINENO."' ERR; make_files "$tenant" "$kind" "$stopped" "$ends" )
  rc=$?
  set -e
  if [ "$rc" -eq 0 ]; then made=$((made + 1)); else failed=$((failed + 1)); rm -rf "${WORK:?}/$tenant"; fi
done <<< "$wanted"

expired="$(psql_q -F $'\t' -c "SELECT id, what, path FROM private.studio_files_expired()")"
removed=0
while IFS=$'\t' read -r id what path; do
  [ -n "$id" ] || continue
  bucket=studio-files; col=file_deleted_at
  if [ "$what" = copy ]; then bucket=studio-copies; col=copy_deleted_at; fi
  if curl_s -X DELETE -H "Content-Type: application/json" -d "$(jq -cn --arg p "$path" '{prefixes:[$p]}')" \
      "$SUPABASE_URL/storage/v1/object/$bucket" >/dev/null; then
    psql_q -v id="$id" >/dev/null <<SQL
UPDATE studio_files SET $col = now() WHERE id = :'id'::uuid;
SQL
    removed=$((removed + 1))
  else
    failed=$((failed + 1))
  fi
done <<< "$expired"

echo "studio files: $made made, $removed removed, $failed failed (copy test: $COPY_TEST_OK)"
[ "$failed" -eq 0 ]
