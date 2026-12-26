#!/usr/bin/env node
// Keeps Cloudflare from rewriting the email addresses on opalswift.com.
//
// Cloudflare's "Email Address Obfuscation" turns every address on a page into a
// link to /cdn-cgi/l/email-protection#..., an address that answers 404. Google
// followed one and listed it under "Not found (404)" in Search Console (Dec 2026).
// Cloudflare leaves alone anything between <!--email_off--> and <!--/email_off-->
// (https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/),
// so at deploy time this wraps the body of every page in those markers.
// Pages in git stay as they are; the deploy runs this after building the blog.
//
//   node scripts/email-off.mjs            wrap every .html page in public/
//   node scripts/email-off.mjs <folder>   wrap every .html page in <folder>
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const OPEN = "<!--email_off-->";
export const CLOSE = "<!--/email_off-->";

/** The page with its whole body inside the email_off markers (unchanged if already wrapped). */
export function emailOff(html) {
  if (html.includes(OPEN)) return html;
  const open = html.match(/<body\b[^>]*>/i);
  const close = html.lastIndexOf("</body>");
  if (!open || close < 0) return html;
  const start = open.index + open[0].length;
  return `${html.slice(0, start)}\n${OPEN}${html.slice(start, close)}${CLOSE}\n${html.slice(close)}`;
}

/** Every .html file under dir. */
export function htmlFiles(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? htmlFiles(p) : p.endsWith(".html") ? [p] : [];
  });
}

export function wrapAll(dir) {
  const files = htmlFiles(dir);
  for (const f of files) {
    const html = readFileSync(f, "utf8");
    const out = emailOff(html);
    if (out !== html) writeFileSync(f, out);
  }
  return files.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "../public"));
  console.log(`email_off: ${wrapAll(dir)} page(s) in ${dir}`);
}
