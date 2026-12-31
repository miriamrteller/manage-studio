/**
 * scripts/ops/studio-files.sh, run from start to finish with a made-up studio: a fake database
 * and file store, and a throwaway key in place of the backup key. As on GitHub, the machine that
 * makes the copy has only the public half.
 *
 * Bug (31 Dec 2026): the first real run made nothing. Two steps that had worked ended with an
 * error code (gpg naming the key without being able to open the copy; "tr | head" for the
 * password), and `set -o pipefail` stopped there without a word. Only running all of it shows that.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../ops/studio-files.sh');
const TENANT = '00000000-0000-4000-8000-000000000001';
const DATA = '{"data":{"people":[{"name":"Made-up client"}]}}';

// Answers the script's four questions and keeps what it saves.
const PSQL = `#!/usr/bin/env bash
sql="$*"
case "$sql" in
  *studio_files_wanted*) [ -z "$FAIL_LIST" ] || { echo "ERROR: down" >&2; exit 1; }
    printf '%s\\tclosing\\t2027-01-01 00:00:00+00\\t2027-06-01 00:00:00+00\\n' "${TENANT}" ;;
  *studio_full_export*) printf '%s\\n' '${DATA}' ;;
  *studio_storage_objects*) printf 'photos\\t${TENANT}/a photo.txt\\n' ;;
  *studio_files_expired*) ;;
  *) printf '%s\\n' "$sql" > "$FAKE/saved"
     cp "$(sed -n "s/.*pw .cat '\\(.*\\)'.*/\\1/p")" "$FAKE/pw" ;;
esac
`;
// Uploads are kept, downloads give them back.
const CURL = `#!/usr/bin/env bash
out=/dev/stdout; body=; url=
while [ $# -gt 0 ]; do case "$1" in
  -o) out="$2"; shift ;; --data-binary) body="\${2#@}"; shift ;;
  -H|-X|-d|--max-time|--retry) shift ;; http*) url="$1" ;; esac; shift; done
f="$FAKE/store/\${url#*/object/}"
if [ -n "$body" ]; then mkdir -p "$(dirname "$f")"; cp "$body" "$f"; else cat "$f" > "$out"; fi
`;

function setUp() {
  const dir = mkdtempSync(join(tmpdir(), 'studio-files-'));
  const bin = join(dir, 'bin');
  const home = join(dir, 'owner');
  mkdirSync(bin);
  mkdirSync(home, { mode: 0o700 });
  for (const [name, text] of [['psql', PSQL], ['curl', CURL]]) {
    writeFileSync(join(bin, name), text);
    chmodSync(join(bin, name), 0o755);
  }
  const gpg = (...args) => execFileSync('gpg', ['--homedir', home, '--batch', '--quiet', '--pinentry-mode', 'loopback', '--passphrase', '', ...args], { stdio: ['ignore', 'pipe', 'ignore'] });
  gpg('--quick-gen-key', 'owner <owner@example.invalid>', 'default', 'default', 'never');
  const key = /^fpr:+([0-9A-F]+):/m.exec(gpg('--with-colons', '--list-keys').toString())[1];
  writeFileSync(join(dir, 'public.asc'), gpg('--armor', '--export', key));
  mkdirSync(join(dir, 'store/photos', TENANT), { recursive: true });
  writeFileSync(join(dir, 'store/photos', TENANT, 'a%20photo.txt'), 'a made-up upload');
  const run = (env = {}) => spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {
      ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE: dir, FAIL_LIST: '',
      DB_URL: 'fake', SUPABASE_URL: 'http://fake', SERVICE_KEY: 'fake', GPG_RECIPIENT: key, GPG_KEY_FILE: join(dir, 'public.asc'), ...env,
    },
  });
  const done = () => {
    spawnSync('gpgconf', ['--homedir', home, '--kill', 'all']);
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, gpg, run, done };
}

test('one studio: the copy opens with the private key, the ZIP opens with its password, and both hold everything', () => {
  const { dir, gpg, run, done } = setUp();
  try {
    const r = run();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /1 uploaded files, copy checked: true/);
    assert.match(r.stdout, /1 made, 0 removed, 0 failed \(copy test: true\)/);
    const saved = readFileSync(join(dir, 'saved'), 'utf8');
    const id = /id=([0-9a-f-]{36})/.exec(saved.replace(/tenant=\S+/, ''))[1];
    assert.match(saved, /checked=true/);

    gpg('-o', join(dir, 'copy.zip'), '-d', join(dir, `store/studio-copies/${TENANT}/${id}.zip.gpg`));
    execFileSync('unzip', ['-q', join(dir, 'copy.zip'), '-d', join(dir, 'copy')]);
    const password = readFileSync(join(dir, 'pw'), 'utf8');
    assert.equal(password.length, 20);
    execFileSync('7z', ['x', `-p${password}`, `-o${join(dir, 'zip')}`, join(dir, `store/studio-files/${TENANT}/${id}.zip`)], { stdio: 'ignore' });
    for (const where of ['copy', 'zip']) {
      assert.equal(readFileSync(join(dir, where, 'data.json'), 'utf8').trim(), DATA, where);
      assert.equal(readFileSync(join(dir, where, 'files/photos', TENANT, 'a photo.txt'), 'utf8'), 'a made-up upload', where);
    }
    // The logs are public.
    assert.ok(!(r.stdout + r.stderr).includes(password) && !(r.stdout + r.stderr).includes(TENANT));
  } finally {
    done();
  }
});

test('a step that fails says where, saves nothing and ends red', () => {
  const { dir, run, done } = setUp();
  try {
    rmSync(join(dir, 'store/photos'), { recursive: true });
    const r = run();
    assert.equal(r.status, 1);
    assert.match(r.stdout, /files were not made: a step failed at line \d+/);
    assert.match(r.stdout, /0 made, 0 removed, 1 failed/);
    assert.equal(existsSync(join(dir, 'saved')), false);
  } finally {
    done();
  }
});

test('a list of studios that cannot be read ends red, never "nothing to do"', () => {
  const { run, done } = setUp();
  try {
    const r = run({ FAIL_LIST: '1' });
    assert.notEqual(r.status, 0);
    assert.doesNotMatch(r.stdout, /0 made/);
  } finally {
    done();
  }
});
