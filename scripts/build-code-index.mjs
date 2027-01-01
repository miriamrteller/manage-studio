#!/usr/bin/env node
/**
 * Build the code index Ask OpalSwift looks in when the guides and the app map don't answer a
 * question (owner yes, 31 Dec 2026: "if it doesn't answer, look in the codebase").
 *
 * Built at each release, from the code that is going live: scripts/ci/deploy-functions.mjs runs
 * it just before the Edge Functions are deployed, so the index always matches the release. The
 * file in git (supabase/functions/_shared/code-index.ts) holds an empty index; nothing reads
 * the code index in tests or on a developer's machine unless it is built there.
 *
 * What goes in: for every file that is part of a page in the app map (the studio's admin pages,
 * the teachers' page and the pages clients see), its code with each wording key replaced by its
 * English words. Wording hidden behind a switch or a release is marked, so Ask OpalSwift shows
 * it only to a studio that has it. The Hebrew words of each file are kept for searching only.
 *
 * What stays out: comments, imports, styling, tests, files with no wording, the platform's own
 * pages, and every file outside the app's pages (server code, settings, plans). The repo is
 * public, so nothing here is secret; no studio data is read.
 *
 * Gzipped and base64-encoded, so it fits inside the assistant-chat function (no new function).
 * To try it locally: `node scripts/build-code-index.mjs` (then `git checkout` the file).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { collectAppMap, gateOf, releaseGatedKeys, stripComments } from './build-app-map.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
export const CODE_INDEX_FILE = join(root, 'supabase/functions/_shared/code-index.ts');
/** Characters of code kept per file: enough for a form and its choices, not a whole page. */
export const PIECE_CHARS = 3000;
/** Hebrew wording kept per file, for searching Hebrew questions. */
const HE_CHARS = 3000;
/** The gzipped index must stay well inside the function's 5 MB limit (server-side bundling). */
export const MAX_INDEX_BYTES = 1_500_000;

const escape = (text) => text.replace(/[⟦⟧|]/g, ' ');

/**
 * The code cut into pieces of at most PIECE_CHARS, never inside a hidden-wording mark: a mark
 * cut open would let its words through unmasked (review, 31 Dec 2026).
 */
export function cutPieces(code) {
  const pieces = [];
  for (let start = 0; start < code.length; ) {
    let end = Math.min(code.length, start + PIECE_CHARS);
    const open = code.lastIndexOf('⟦', end - 1);
    if (end < code.length && open >= start && code.indexOf('⟧', open) >= end) end = open > start ? open : code.indexOf('⟧', open) + 1;
    pieces.push(code.slice(start, end));
    start = end;
  }
  return pieces;
}

/** One file's code as Ask OpalSwift reads it: wording in, comments, imports and styling out. */
export function pieceCode(text, wording, gateFor) {
  let code = stripComments(text)
    .replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*import\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/\bclassName=(\{`[^`]*`\}|"[^"]*"|'[^']*'|\{cn\([^)]*\)\}|\{[^{}]*\})/g, '')
    .replace(/\bdata-tour="[^"]*"/g, '');
  code = code.replace(/(['"`])([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)\1/g, (whole, _q, key) => {
    const words = wording.get(key);
    if (!words) return whole;
    const gate = gateFor(key);
    return gate ? `⟦${gate}|${escape(words)}⟧` : JSON.stringify(words);
  });
  // Wording picked by a value (t(`studio_setup.payment_${slug}`)): list every choice it can be.
  const picked = [];
  for (const m of text.matchAll(/`([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*\.[A-Za-z0-9_]*)\$\{/g)) {
    for (const [key, words] of wording) {
      if (!key.startsWith(m[1]) || key.slice(m[1].length).includes('.') || gateFor(key)) continue;
      const line = `${key.slice(m[1].length)}: ${JSON.stringify(words)}`;
      if (!picked.includes(line)) picked.push(line);
    }
  }
  if (picked.length > 0) code = `/* wording by value: ${picked.join("; ")} */\n${code}`;
  return code.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

const SHARED_DIR = join(root, 'packages/shared/src');
/**
 * Shared rule files left out of the index: prices and offers that are not for every studio to
 * hear (the founder price is never public; what a card account costs OpalSwift), generated database types, legal templates (the
 * documents themselves are the source), the platform's own setup presets and feature list, and
 * the list of modules (index), which holds no rule.
 */
const RULES_LEFT_OUT = [/^index$/, /^config\/feature-registry$/, /^config\/skins$/, /^platformPlan$/, /^freeCoupon$/, /^cardAccountCosts$/, /^database\.types$/, /^legal\//, /^config\/tenant-presets$/, /^setupOffer/, /^founder/i];

/** A shared module's file, or undefined: "money" → packages/shared/src/money.ts. */
function sharedFile(name) {
  for (const f of [`${name}.ts`, `${name}/index.ts`]) {
    const file = join(SHARED_DIR, f);
    if (existsSync(file)) return file;
  }
  return undefined;
}

/** The shared modules a file uses: '@shared/x' from the app, './x' inside packages/shared. */
function sharedImports(file, text) {
  const names = [];
  for (const m of text.matchAll(/from\s+['"](@shared\/|\.{1,2}\/)([^'"]+)['"]/g)) {
    let name = m[2].replace(/\.(js|ts)$/, '');
    if (m[1] !== '@shared/') {
      if (!file.startsWith(SHARED_DIR)) continue;
      name = relative(SHARED_DIR, join(dirname(file), m[1], name)).split(sep).join('/');
      if (name.startsWith('..')) continue;
    }
    names.push(name);
  }
  return names;
}

/**
 * The rules behind the pages: each shared module a page's files use (and the ones those use),
 * with the pages it is behind. Limits, timings, amounts and which payment way needs what are
 * written once there (single source of truth), so this is where the answers to "how long",
 * "how many" and "what do I need for" are.
 */
function collectRules(pageFiles, wording, gateFor, hebrewOf) {
  const pagesOf = new Map();
  const queue = [];
  const reach = (name, pages) => {
    if (RULES_LEFT_OUT.some((re) => re.test(name))) return;
    const file = sharedFile(name);
    if (!file) return;
    const known = pagesOf.get(name);
    if (known) {
      const before = known.size;
      for (const p of pages) known.add(p);
      if (known.size === before) return;
    } else pagesOf.set(name, new Set(pages));
    queue.push(name);
  };
  for (const [file, pages] of pageFiles) for (const name of sharedImports(file, readFileSync(file, 'utf8'))) reach(name, pages);
  while (queue.length > 0) {
    const name = queue.shift();
    const file = sharedFile(name);
    for (const next of sharedImports(file, readFileSync(file, 'utf8'))) reach(next, pagesOf.get(name));
  }
  const pieces = [];
  for (const [name, pages] of [...pagesOf].sort((a, b) => a[0].localeCompare(b[0]))) {
    const text = readFileSync(sharedFile(name), 'utf8');
    const code = pieceCode(text, wording, gateFor);
    const he = hebrewOf(text);
    if (!code) continue;
    const cut = cutPieces(code);
    cut.forEach((chunk, i) => {
      pieces.push({
        part: cut.length > 1 ? `Rules: ${name} (${i + 1} of ${cut.length})` : `Rules: ${name}`,
        pages: [...pages].sort(),
        code: chunk,
        he,
      });
    });
  }
  return pieces;
}

const SERVER_DIR = join(root, 'supabase/functions/_shared');
/** Server files whose numbers are not for studios: sign-in and abuse limits, the platform's own, this assistant. */
const SERVER_LEFT_OUT = /^(assistant|app-|ai-|platform-|monitoring|rate-limit|own-studio-link|client-login|turnstile|captcha|security|secret|edge-|cors|code-index|provision-|read-all|signup-)/;
/** Numbers that are about running the service, not about a studio's work. */
const SERVER_NAME_LEFT_OUT = /(RATE|ATTEMPT|LOCK|TOKEN|SECRET|RETRY|TIMEOUT|_MS$|BYTES|CONCURREN|BATCH|PAGE_SIZE|CHUNK)/;

/**
 * The server's own timings and limits (how many reminders, how many days a link lasts): each
 * file's exported numbers only, never its code, strings or comments.
 */
function collectServerNumbers() {
  const pieces = [];
  for (const name of readdirSync(SERVER_DIR).sort()) {
    if (!name.endsWith('.ts') || name.endsWith('.test.ts') || SERVER_LEFT_OUT.test(name)) continue;
    const text = stripComments(readFileSync(join(SERVER_DIR, name), 'utf8'));
    const lines = [];
    for (const m of text.matchAll(/^export const ([A-Z][A-Z0-9_]+)\s*(?::[^=]+)?=\s*([^;]+);/gm)) {
      const value = m[2].replace(/\s+as const$/, '').replace(/\s+/g, ' ').trim();
      if (SERVER_NAME_LEFT_OUT.test(m[1]) || !/^[\d\s*+\-.,[\]{}:_a-z]+$/i.test(value) || !/\d/.test(value) || /["'`]/.test(value)) continue;
      lines.push(`${m[1]} = ${value}`);
    }
    if (lines.length === 0) continue;
    pieces.push({ part: `Server rules: ${name.replace(/\.ts$/, '')}`, pages: [], code: lines.join('\n').slice(0, PIECE_CHARS), he: '' });
  }
  return pieces;
}

export function collectCodeIndex() {
  const { pageParts, base, map } = collectAppMap();
  const byRelease = releaseGatedKeys(base.en);
  const gateFor = (key) => gateOf(key) ?? (byRelease.has(key) ? `release:${byRelease.get(key)}` : undefined);
  const wording = new Map([...base.en].map(([key, value]) => [key, String(value).replace(/\s+/g, ' ').trim()]));

  // The Hebrew words a file shows (not those behind a switch), for searching Hebrew questions.
  const hebrewOf = (text) =>
    [...new Set([...text.matchAll(/['"`]([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)['"`]/g)].map((m) => m[1]))]
      .filter((k) => wording.has(k) && !gateFor(k))
      .map((k) => String(base.he.get(k) ?? '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join(' | ')
      .slice(0, HE_CHARS);
  const pieces = new Map();
  const pageFiles = new Map();
  for (const [path, parts] of pageParts) {
    if (!map[path]) continue;
    for (const { file, part } of parts) {
      if (!pageFiles.has(file)) pageFiles.set(file, new Set());
      pageFiles.get(file).add(path);
      const piece = pieces.get(file);
      if (piece) {
        if (!piece.pages.includes(path)) piece.pages.push(path);
        continue;
      }
      const text = readFileSync(file, 'utf8');
      const he = hebrewOf(text);
      pieces.set(file, { part, pages: [path], code: cutPieces(pieceCode(text, wording, gateFor))[0] ?? '', he });
    }
  }
  const pagesList = [...pieces.values()].sort((a, b) => a.part.localeCompare(b.part) || a.pages[0].localeCompare(b.pages[0]));
  return [...pagesList, ...collectRules(pageFiles, wording, gateFor, hebrewOf), ...collectServerNumbers()];
}

export function buildCodeIndexSource(pieces = collectCodeIndex()) {
  const packed = gzipSync(Buffer.from(JSON.stringify(pieces)), { level: 9 }).toString('base64');
  if (packed.length > MAX_INDEX_BYTES) throw new Error(`code index is ${packed.length} bytes, over ${MAX_INDEX_BYTES}`);
  return codeIndexSource(packed);
}

/** The module: the gzipped index as base64 ("" in git: built at each release). */
export function codeIndexSource(packed) {
  return `/** Built by scripts/build-code-index.mjs at each release (empty in git) — do not edit. */
export const CODE_INDEX_GZ_BASE64 = ${JSON.stringify(packed)};
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const source = buildCodeIndexSource();
  writeFileSync(CODE_INDEX_FILE, source);
  console.log(`Wrote ${CODE_INDEX_FILE} (${source.length} bytes)`);
}
