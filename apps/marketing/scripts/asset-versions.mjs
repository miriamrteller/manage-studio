#!/usr/bin/env node
// A returning visitor sees a change on opalswift.com at once.
//
// Browsers keep the site's .js and .css files for a while and reuse them without asking. The
// prices are written by joining-price.js, so on 29 Dec 2026 a browser that had opened the site
// before a price change still showed the old lines after the new version was live. At deploy time
// this puts each file's own fingerprint in its address on every page
// (/joining-price.js?v=1a2b3c4d5e): a changed file has a new address, so it is always fetched,
// and an unchanged one is still reused. Pages in git stay as they are.
//
//   node scripts/asset-versions.mjs            every .html page in public/
//   node scripts/asset-versions.mjs <folder>   every .html page in <folder>
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { htmlFiles } from "./email-off.mjs";

/** The site's own scripts and styles on a page: src="/x.js", href="/x.css" (with or without ?v=). */
const ASSET = /\b(src|href)="(\/[\w./-]+\.(?:js|css))(?:\?v=[0-9a-f]+)?"/g;

/** The page with each of the site's own files at its fingerprinted address. */
export function versioned(html, fingerprint) {
  return html.replace(ASSET, (all, attr, path) => {
    const v = fingerprint(path);
    return v ? `${attr}="${path}?v=${v}"` : all;
  });
}

export function versionAll(dir) {
  const known = new Map();
  const fingerprint = (path) => {
    if (!known.has(path)) {
      const file = join(dir, path);
      known.set(path, existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 10) : null);
    }
    return known.get(path);
  };
  const files = htmlFiles(dir);
  for (const f of files) {
    const html = readFileSync(f, "utf8");
    const out = versioned(html, fingerprint);
    if (out !== html) writeFileSync(f, out);
  }
  return files.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "../public"));
  console.log(`asset versions: ${versionAll(dir)} page(s) in ${dir}`);
}
