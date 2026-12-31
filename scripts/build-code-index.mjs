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
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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

export function collectCodeIndex() {
  const { pageParts, base, map } = collectAppMap();
  const byRelease = releaseGatedKeys(base.en);
  const gateFor = (key) => gateOf(key) ?? (byRelease.has(key) ? `release:${byRelease.get(key)}` : undefined);
  const wording = new Map([...base.en].map(([key, value]) => [key, String(value).replace(/\s+/g, ' ').trim()]));

  const pieces = new Map();
  for (const [path, parts] of pageParts) {
    if (!map[path]) continue;
    for (const { file, part } of parts) {
      const piece = pieces.get(file);
      if (piece) {
        if (!piece.pages.includes(path)) piece.pages.push(path);
        continue;
      }
      const text = readFileSync(file, 'utf8');
      const keys = [...new Set([...text.matchAll(/['"`]([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)['"`]/g)].map((m) => m[1]))].filter((k) => wording.has(k));
      const he = keys
        .filter((k) => !gateFor(k))
        .map((k) => String(base.he.get(k) ?? '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join(' | ')
        .slice(0, HE_CHARS);
      pieces.set(file, { part, pages: [path], code: pieceCode(text, wording, gateFor).slice(0, PIECE_CHARS), he });
    }
  }
  return [...pieces.values()].sort((a, b) => a.part.localeCompare(b.part) || a.pages[0].localeCompare(b.pages[0]));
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
