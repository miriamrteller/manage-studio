// CI starts a local Supabase only through .github/actions/supabase-start, which reserves
// Supabase's ports first and prints what holds them if starting fails (25 Dec 2026: "address
// already in use" on 54322 on a fresh runner). A new workflow that runs `supabase start`
// itself would skip that, so this test fails on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname;
const SHARED = '.github/actions/supabase-start/action.yml';

function yamlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return yamlFiles(full);
    return /\.ya?ml$/.test(name) ? [full] : [];
  });
}

test('only the shared action runs `supabase start`', () => {
  const offenders = [];
  for (const file of yamlFiles(join(ROOT, '.github'))) {
    const rel = relative(ROOT, file);
    if (rel === SHARED) continue;
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*#/.test(line)) return;
      if (/\bsupabase\s+start\b/.test(line)) offenders.push(`${rel}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, [], `use ${SHARED} instead`);
});

test('the shared action reserves the ports before starting', () => {
  const action = readFileSync(join(ROOT, SHARED), 'utf8');
  assert.ok(action.indexOf('sysctl -w net.ipv4.ip_local_reserved_ports') < action.indexOf('pnpm exec supabase start'));
});

// Runs the action's own script with stand-ins for sudo, docker, pnpm and sleep, and returns the
// order they were called in. `held` is how many looks at the ports find a closing connection.
function runAction(held) {
  const dir = mkdtempSync(join(tmpdir(), 'supabase-start-'));
  const log = join(dir, 'log');
  const tool = (name, body) => {
    writeFileSync(join(dir, name), `#!/bin/bash\necho "${name} $1 $2 $3" >> "${log}"\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  tool('sudo', `if [ "$1" = ss ]; then n=$(grep -c "sudo ss" "${log}"); [ "$n" -le ${held} ] && echo "TIME-WAIT 0 0 10.0.0.1:54322 10.0.0.2:443"; fi; exit 0`);
  tool('sleep', '');
  tool('docker', '');
  tool('pnpm', '');
  const script = readFileSync(join(ROOT, SHARED), 'utf8').split('run: |\n')[1];
  try {
    execFileSync('bash', ['-e', '-o', 'pipefail', '-c', script], {
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, EXCLUDE: 'studio' },
    });
    return readFileSync(log, 'utf8').trim().split('\n').map((line) => line.trim());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a free port range starts at once', () => {
  const calls = runAction(0);
  assert.ok(!calls.some((c) => c.startsWith('sleep')), calls.join('\n'));
  assert.equal(calls.at(-1), 'pnpm exec supabase start');
});

test('a port still closing from an earlier download is waited for before starting', () => {
  const calls = runAction(4);
  assert.equal(calls.filter((c) => c.startsWith('sleep')).length, 4);
  assert.equal(calls.at(-1), 'pnpm exec supabase start');
});

test('a port that never frees still tries to start, after longer than the 60 seconds Linux keeps it', () => {
  const calls = runAction(1000);
  const waited = calls.filter((c) => c.startsWith('sleep')).reduce((sum, c) => sum + Number(c.split(' ')[1]), 0);
  assert.ok(waited > 60, `waited ${waited}s`);
  assert.equal(calls.at(-1), 'pnpm exec supabase start');
});
