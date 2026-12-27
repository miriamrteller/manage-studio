#!/usr/bin/env node
// Every Edge Function can find every package it imports, through its own import map.
//
//   node scripts/ci/edge-import-maps.mjs            # all functions
//   node scripts/ci/edge-import-maps.mjs a b        # only these
//
// Why: release #318 (24 Dec 2026) failed at "Deploy all Edge Functions" because #924 made
// create-enrolment-intake send an email, which pulls in @react-email/render through the
// shared email code, but that function's own deno.json had no entry for it. Deno resolves a
// bare import ("zod", "@react-email/render") only through the function's import map, so the
// bundle failed on Supabase. CI never bundled functions, so nothing noticed before the release.
//
// This is a static check, no Deno and no network: from each function's entrypoint it follows
// every local import (relative paths and import-map entries that point at local files, e.g.
// "shared/email"), across _shared, and checks that every bare import it meets is in that
// function's import map (an exact key, or a key ending in "/" that it starts with).
// Which map a function uses: config.toml's import_map for it if set, else its own deno.json /
// deno.jsonc / import_map.json, else supabase/functions/import_map.json.
// `import type` lines and `.d.ts` imports are skipped: types are erased and never bundled
// (send-auth-email has imported "@supabase/functions-js/edge-runtime.d.ts" with no map
// entry since November and has deployed every release).

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoFunctions } from './edge-function-limit.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SUPABASE = join(ROOT, 'supabase');
const FUNCTIONS = join(SUPABASE, 'functions');

/** Specifiers Deno resolves without an import map. */
const SELF_RESOLVING = /^(\.{0,2}\/|https?:|npm:|jsr:|node:|data:|file:)/;

/** import map settings per function from config.toml: { name: { importMap, entrypoint } } */
export function configEntries(toml) {
  const out = {};
  let current = null;
  for (const line of toml.split('\n')) {
    const header = /^\s*\[functions\.([A-Za-z0-9_-]+)\]\s*$/.exec(line);
    if (header) {
      current = out[header[1]] = {};
      continue;
    }
    if (/^\s*\[/.test(line)) {
      current = null;
      continue;
    }
    const kv = /^\s*(import_map|entrypoint)\s*=\s*"([^"]+)"/.exec(line);
    if (current && kv) current[kv[1] === 'import_map' ? 'importMap' : 'entrypoint'] = kv[2];
  }
  return out;
}

/** Strips comments (keeps string contents) so commented-out imports don't count. */
function withoutComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

/** Specifiers a source file imports at runtime (static, re-export, side-effect and dynamic). */
export function importsOf(code) {
  const text = withoutComments(code);
  const found = new Set();
  const patterns = [
    /(?:^|[;\n}])\s*import\s+(?!type\b)(?:[\w$*{}\s,]+?\s+from\s+)?['"]([^'"]+)['"]/g,
    /(?:^|[;\n}])\s*export\s+(?!type\b)(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of text.matchAll(re)) found.add(m[1]);
  return [...found];
}

/** The map entry for a bare specifier: exact key, else the longest key ending in "/" it starts with. */
export function resolveBare(spec, imports) {
  if (Object.hasOwn(imports, spec)) return imports[spec];
  let best = null;
  for (const key of Object.keys(imports)) {
    if (key.endsWith('/') && spec.startsWith(key) && (!best || key.length > best.length)) best = key;
  }
  return best ? imports[best] + spec.slice(best.length) : undefined;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, ''));
}

/** The import map file a function uses. */
export function importMapFor(name, config) {
  const set = config[name]?.importMap;
  if (set) return resolve(SUPABASE, set);
  for (const f of ['deno.json', 'deno.jsonc', 'import_map.json']) {
    const p = join(FUNCTIONS, name, f);
    if (existsSync(p)) return p;
  }
  return join(FUNCTIONS, 'import_map.json');
}

const FILE_EXTENSIONS = ['', '.ts', '.tsx', '.js', '.mjs', '.jsx', '/index.ts', '/index.js'];

function localFile(base) {
  for (const ext of FILE_EXTENSIONS) {
    const p = base + ext;
    if (existsSync(p) && !p.endsWith('/')) {
      try {
        readFileSync(p);
        return p;
      } catch {
        /* a directory */
      }
    }
  }
  return null;
}

/** Bare imports a function reaches that its import map can't resolve: [{ spec, file }]. */
export function missingImports(name, config = configEntries(readFileSync(join(SUPABASE, 'config.toml'), 'utf8'))) {
  const mapFile = importMapFor(name, config);
  if (!existsSync(mapFile)) return [{ spec: '(import map)', file: relative(ROOT, mapFile) }];
  const imports = readJson(mapFile).imports ?? {};
  const mapDir = dirname(mapFile);
  const entry = config[name]?.entrypoint ? resolve(SUPABASE, config[name].entrypoint) : join(FUNCTIONS, name, 'index.ts');

  const missing = [];
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    let code;
    try {
      code = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const spec of importsOf(code)) {
      if (spec.endsWith('.d.ts')) continue;
      let target = null;
      if (/^\.{1,2}\//.test(spec) || spec.startsWith('/')) {
        target = resolve(dirname(file), spec);
      } else if (SELF_RESOLVING.test(spec)) {
        continue;
      } else {
        const mapped = resolveBare(spec, imports);
        if (mapped === undefined) {
          missing.push({ spec, file: relative(ROOT, file) });
          continue;
        }
        if (/^\.{0,2}\//.test(mapped)) target = resolve(mapDir, mapped);
        else continue; // npm:, jsr:, https: — Deno fetches it
      }
      const local = target && localFile(target);
      if (local) queue.push(local);
    }
  }
  return missing;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : repoFunctions();
  let bad = 0;
  for (const name of names) {
    const missing = missingImports(name);
    if (!missing.length) continue;
    bad++;
    const specs = [...new Set(missing.map((m) => m.spec))];
    console.log(`::error::${name}: not in its import map: ${specs.join(', ')} (first from ${missing[0].file})`);
  }
  console.log(bad ? `${bad} function(s) would fail to bundle.` : `All ${names.length} functions resolve every import.`);
  process.exit(bad ? 1 : 0);
}
