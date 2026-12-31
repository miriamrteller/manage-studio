// backup-prod-to-r2.sh with stand-ins for the database and Cloudflare: when one of the smaller
// files can't be made, the dump must still be uploaded, a release goes on, and the nightly run fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = new URL('./backup-prod-to-r2.sh', import.meta.url).pathname;

function run({ prefix, broken }) {
  const dir = mkdtempSync(join(tmpdir(), 'backup-'));
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    mkdirSync(join(dir, 'gpg'), { mode: 0o700 });
    const stub = (name, body) => {
      writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`);
      chmodSync(join(bin, name), 0o755);
    };
    stub('supabase', `[[ "$*" == *"--schema auth,storage"* && -n "$BROKEN" ]] && exit 1
while [ $# -gt 0 ]; do [ "$1" = -f ] && out=$2; shift; done
printf 'x\\n\\nCREATE POLICY "p" ON "storage"."objects" FOR SELECT USING (true);\\n' > "$out"`);
    stub('psql', `[[ "$*" == *migrations.csv* ]] && echo v > migrations.csv
while [ $# -gt 0 ]; do [ "$1" = -o ] && echo line > "$2"; shift; done
echo 1`);
    stub('aws', `echo "$*" >> "$UPLOADS"`);
    // Keep a readable copy of what would be encrypted, by listing the archive.
    stub('gpg', `while [ $# -gt 0 ]; do [ "$1" = -o ] && out=$2; last=$1; shift; done
[ -z "$out" ] || { tar tzf "$last" > "$LISTING"; tar xzOf "$last" manifest.json > "$MANIFEST"; echo secret > "$out"; }`);
    const env = {
      PATH: `${bin}:${process.env.PATH}`, HOME: dir, DB_URL: 'x', R2_ACCOUNT_ID: 'x', GPG_RECIPIENT: 'x', BUCKET: 'b',
      GITHUB_SHA: 'abcdef1234567', PREFIX: prefix, BROKEN: broken ? '1' : '',
      UPLOADS: join(dir, 'uploads'), LISTING: join(dir, 'listing'), MANIFEST: join(dir, 'manifest'),
    };
    const { status, stdout, stderr } = spawnSync('bash', [SCRIPT], { env, encoding: 'utf8' });
    return {
      status, output: stdout + stderr,
      uploads: readFileSync(env.UPLOADS, 'utf8'),
      complete: JSON.parse(readFileSync(env.MANIFEST, 'utf8')).complete,
      files: readFileSync(env.LISTING, 'utf8').trim().split('\n').sort(),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const CORE = ['data.sql', 'manifest.json', 'migrations.csv', 'schema.sql'];

test('a complete backup uploads every file a restore needs', () => {
  const r = run({ prefix: 'nightly', broken: false });
  assert.equal(r.status, 0, r.output);
  assert.deepEqual(r.files, [...CORE, 'cron.sql', 'custom.sql', 'structure.txt'].sort());
  // The time is in the name, so a second run that day never replaces the first.
  assert.match(r.uploads, /nightly\/\d{4}-\d\d-\d\dT\d{4}Z_abcdef1\.tar\.gz\.gpg/);
  assert.equal(r.complete, true);
});

test('nightly: the dump is still uploaded, and the run fails', () => {
  const r = run({ prefix: 'nightly', broken: true });
  assert.equal(r.status, 1);
  assert.match(r.uploads, /nightly\/.*\.tar\.gz\.gpg/);
  assert.deepEqual(r.files, [...CORE, 'cron.sql', 'structure.txt'].sort(), 'one failed file does not drop the others');
  assert.equal(r.complete, false);
});

test('before a release: the dump is uploaded and the release goes on', () => {
  const r = run({ prefix: 'predeploy', broken: true });
  assert.equal(r.status, 0, r.output);
  assert.match(r.uploads, /predeploy\/.*\.tar\.gz\.gpg/);
  assert.equal(r.complete, false);
  assert.match(r.output, /::warning::Not finished/);
});
