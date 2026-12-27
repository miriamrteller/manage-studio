// Release #318 (24 Dec 2026) failed: #924 made create-enrolment-intake send an email, and its
// own deno.json had no entry for @react-email/render (reached through the shared email code).
// CI never bundled Edge Functions, so nothing noticed before the release. This checks, without
// Deno or network, that every function can resolve every package it imports through its own map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importsOf, missingImports, resolveBare, configEntries } from './edge-import-maps.mjs';
import { repoFunctions } from './edge-function-limit.mjs';

test('every Edge Function resolves every import through its own import map', () => {
  const config = configEntries(readFileSync(new URL('../../supabase/config.toml', import.meta.url), 'utf8'));
  const broken = repoFunctions()
    .map((name) => ({ name, missing: [...new Set(missingImports(name, config).map((m) => m.spec))] }))
    .filter((f) => f.missing.length)
    .map((f) => `${f.name}: ${f.missing.join(', ')}`);
  assert.deepEqual(broken, [], 'Add these to the function\'s deno.json "imports" (copy the entries from supabase/functions/import_map.json)');
});

test('finds runtime imports, skips type-only ones and comments', () => {
  const code = `
    import { z } from "zod";
    import type { Foo } from "only-types";
    import "./side.ts";
    export { a } from '../_shared/a.ts';
    export * from "re-export";
    // import { gone } from "commented";
    const m = await import("dynamic");
  `;
  assert.deepEqual(importsOf(code).sort(), ['../_shared/a.ts', './side.ts', 'dynamic', 're-export', 'zod'].sort());
});

test('resolves exact keys and the longest "/" prefix, like Deno', () => {
  const map = { react: 'npm:react@18', 'react/': 'npm:react@18/', '@a/b/': 'npm:@a/b@1/' };
  assert.equal(resolveBare('react', map), 'npm:react@18');
  assert.equal(resolveBare('react/jsx-runtime', map), 'npm:react@18/jsx-runtime');
  assert.equal(resolveBare('@a/b/c', map), 'npm:@a/b@1/c');
  assert.equal(resolveBare('@react-email/render', map), undefined);
});

test('reads import_map and entrypoint per function from config.toml', () => {
  const cfg = configEntries(`
[functions.a]
enabled = true
import_map = "./functions/a/deno.json"
entrypoint = "./functions/a/index.ts"

[functions.b]
verify_jwt = false

[auth]
import_map = "./not/a/function.json"
`);
  assert.deepEqual(cfg, { a: { importMap: './functions/a/deno.json', entrypoint: './functions/a/index.ts' }, b: {} });
});
