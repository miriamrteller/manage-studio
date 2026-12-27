// CI starts a local Supabase only through .github/actions/supabase-start, which reserves
// Supabase's ports first and prints what holds them if starting fails (25 Dec 2026: "address
// already in use" on 54322 on a fresh runner). A new workflow that runs `supabase start`
// itself would skip that, so this test fails on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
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
