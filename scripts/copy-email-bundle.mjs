#!/usr/bin/env node
/**
 * Copy packages/shared/dist into supabase/functions/_shared/email-dist
 * so Edge deploys include the React Email renderer (monorepo-safe).
 */
import { cpSync, rmSync, mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'packages/shared/dist');
const dest = join(root, 'supabase/functions/_shared/email-dist');

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });

console.log(`Copied email bundle: ${src} -> ${dest}`);

// Point Deno at each module's emitted .d.ts. Without this, `deno check` sees
// the bundle as untyped JS and type-only exports (Language, ...) vanish.
// Comment only; no runtime effect.
function addSelfTypes(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) { addSelfTypes(path); continue; }
    if (!entry.name.endsWith('.js')) continue;
    const dts = entry.name.replace(/\.js$/, '.d.ts');
    if (!existsSync(join(dir, dts))) continue;
    const code = readFileSync(path, 'utf8');
    if (code.startsWith('/* @ts-self-types=')) continue;
    writeFileSync(path, `/* @ts-self-types="./${dts}" */\n${code}`);
  }
}
addSelfTypes(dest);

// Most functions' own deno.json maps do not list these packages, so a bare import of
// them would not resolve. Point the bundle straight at npm, at the version
// supabase/functions/import_map.json pins.
const NPM_DIRECT = ['@hebcal/core'];
const pinned = JSON.parse(readFileSync(join(root, 'supabase/functions/import_map.json'), 'utf8')).imports;
function pointAtNpm(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) { pointAtNpm(path); continue; }
    if (!/\.(js|d\.ts)$/.test(entry.name)) continue;
    const code = readFileSync(path, 'utf8');
    const pointed = NPM_DIRECT.reduce(
      (text, pkg) => text.replaceAll(`'${pkg}'`, JSON.stringify(pinned[pkg])).replaceAll(`"${pkg}"`, JSON.stringify(pinned[pkg])),
      code,
    );
    if (pointed !== code) writeFileSync(path, pointed);
  }
}
pointAtNpm(dest);

// Pre-render HTML shells (React Email cannot run reliably in Deno Edge).
await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'build-auth-email-shells.mjs')).href);
await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'build-payment-email-shells.mjs')).href);
await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'build-enrolment-confirmation-email-shells.mjs')).href);
await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'build-admin-announcement-email-shells.mjs')).href);
await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'build-photographer-email-shells.mjs')).href);
await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'build-waiver-reminder-email-shells.mjs')).href);
await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'build-notice-email-shells.mjs')).href);
