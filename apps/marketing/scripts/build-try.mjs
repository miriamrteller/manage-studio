#!/usr/bin/env node
/**
 * Builds the "Try it" example studios into public/try/<id>/ (not committed).
 *
 * Each is the app's browser-only demo build (apps/web/src/demo, VITE_DEMO_MODE): the app's
 * own screens with made-up data, no database, no emails, no payments. It is built from the
 * code being deployed, so every new screen is in it, and it is built as a studio with
 * "Get new features early" off, so it only shows what studios have today.
 *
 *   node scripts/build-try.mjs          build every example studio
 *   node scripts/build-try.mjs --check  only check that try.js and this list agree
 *
 * Needs the whole workspace installed (pnpm install at the repo root).
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const marketing = join(here, '..');
const web = join(marketing, '..', 'web');

/** id under /try/ → VITE_DEMO_STUDIO value and the demo build's output folder. */
export const EXAMPLE_STUDIOS = {
  dance: { studio: 'ballet', out: 'dist-demo-ballet' },
  appointments: { studio: 'appointments', out: 'dist-demo-appointments' },
  therapist: { studio: 'therapist', out: 'dist-demo-therapist' },
  trainer: { studio: 'trainer', out: 'dist-demo-trainer' },
  photographer: { studio: 'photographer', out: 'dist-demo' },
};

/** The example studios try.js opens: each must be built here. */
export function demosInTryJs(source) {
  const block = /var EDITIONS = \{([\s\S]*?)\};/.exec(source);
  if (!block) throw new Error('try.js: EDITIONS not found');
  return [...new Set([...block[1].matchAll(/:\s*'(\w+)'/g)].map((m) => m[1]))];
}

function check() {
  const used = demosInTryJs(readFileSync(join(marketing, 'public', 'try.js'), 'utf8'));
  const missing = used.filter((id) => !EXAMPLE_STUDIOS[id]);
  if (missing.length) {
    console.error(`try.js opens example studios this script doesn't build: ${missing.join(', ')}`);
    process.exit(1);
  }
  console.log(`try.js and build-try.mjs agree: ${used.join(', ')}`);
}

function build() {
  for (const [id, { studio, out }] of Object.entries(EXAMPLE_STUDIOS)) {
    console.log(`Building the ${id} example studio…`);
    execFileSync('pnpm', ['run', 'build'], {
      cwd: web,
      stdio: 'inherit',
      env: {
        ...process.env,
        VITE_DEMO_MODE: 'true',
        VITE_DEMO_STUDIO: studio,
        // Never the dev website's studio picker: that would count as "new features early".
        VITE_DEV_STUDIO_PICKER: '',
      },
    });
    const from = join(web, out);
    const to = join(marketing, 'public', 'try', id);
    if (!existsSync(join(from, 'index.html'))) throw new Error(`${from}/index.html is missing`);
    rmSync(to, { recursive: true, force: true });
    cpSync(from, to, { recursive: true });
    console.log(`→ public/try/${id}/`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) check();
  else {
    check();
    build();
  }
}
