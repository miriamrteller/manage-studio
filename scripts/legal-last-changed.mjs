#!/usr/bin/env node
// The day each legal document's text last really changed (31 Dec 2026), the single source of
// the "Last updated" date on opalswift.com's legal pages and on the documents in the app.
//
//   node scripts/legal-last-changed.mjs          stamps today (Israel) on every document whose
//                                                text changed, in packages/shared/src/legal/last-changed.json
//   node scripts/legal-last-changed.mjs --check  fails when a document's text changed without
//                                                a new date (apps/web legal-last-changed.test.ts)
//
// "Text" is what readers see: not the internal header, the drafting notes after the last "---"
// or the date itself (legalShownText). Studios are never asked to accept the terms again because
// of a date: that only follows PLATFORM_TERMS_IMPORTANT_CHANGES.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { legalHasLastUpdated, legalShownText } from "../packages/shared/src/legal/legal-shown-text.ts";
import { studioDate } from "../packages/shared/src/studioTime.ts";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LEGAL = join(repo, "docs/legal");
export const LAST_CHANGED_FILE = join(repo, "packages/shared/src/legal/last-changed.json");

/** Fingerprint of a document's shown text, English and Hebrew together. */
export function fingerprint(en, he) {
  return createHash("sha256").update(legalShownText(en)).update("\n\0\n").update(legalShownText(he)).digest("hex").slice(0, 16);
}

/** Every docs/legal document (both languages) that has a "Last updated" line, with its fingerprint. */
export function currentFingerprints() {
  const out = {};
  for (const f of readdirSync(LEGAL).filter((n) => n.endsWith(".en.md")).sort()) {
    const base = f.slice(0, -".en.md".length);
    const he = join(LEGAL, `${base}.he.md`);
    if (!existsSync(he)) continue;
    const enText = readFileSync(join(LEGAL, f), "utf8");
    const heText = readFileSync(he, "utf8");
    if (!legalHasLastUpdated(enText) && !legalHasLastUpdated(heText)) continue;
    out[base] = fingerprint(enText, heText);
  }
  return out;
}

/** Documents whose text changed since their date (or that have no date yet). */
export function staleDocuments(stored = JSON.parse(readFileSync(LAST_CHANGED_FILE, "utf8"))) {
  const now = currentFingerprints();
  return Object.keys(now).filter((base) => stored[base]?.text !== now[base]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const stored = existsSync(LAST_CHANGED_FILE) ? JSON.parse(readFileSync(LAST_CHANGED_FILE, "utf8")) : {};
  const stale = staleDocuments(stored);
  if (process.argv.includes("--check")) {
    for (const base of stale) {
      console.error(`::error::docs/legal/${base}: its text changed but its "Last updated" date did not. Run: node scripts/legal-last-changed.mjs`);
    }
    process.exit(stale.length ? 1 : 0);
  }
  const now = currentFingerprints();
  const today = studioDate();
  const next = {};
  for (const base of Object.keys(now)) next[base] = stale.includes(base) ? { date: today, text: now[base] } : stored[base];
  writeFileSync(LAST_CHANGED_FILE, JSON.stringify(next, null, 2) + "\n");
  for (const base of stale) console.log(`${base}: last changed ${today}`);
}
