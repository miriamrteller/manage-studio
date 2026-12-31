#!/usr/bin/env node
// Builds the public legal pages of opalswift.com from docs/legal:
//   public/terms.html          ← 01-platform-terms.{he,en}.md
//   public/privacy.html        ← 04-opalswift-privacy-policy.{he,en}.md
//   public/accessibility.html  ← 06-accessibility-statement.opalswift.{he,en}.md
//     (OpalSwift's own statement; 06-accessibility-statement.{he,en}.md is the
//     per-studio template and is not published here)
//
// The Markdown is the source of truth. This script converts it as written:
//   - drops the internal header (the "Draft, not legal advice" quote block)
//     and the drafting notes after the last "---" (sources, notes for the
//     lawyer); neither is part of the legal text
//   - fills only the values the owner gave (FILL below)
//   - shows every other [[placeholder]] as a visible "to be completed" mark
//   - turns links to other docs/legal files into site links, or plain text
//     when that document is not published
//
//   pnpm -C apps/marketing build:legal          (writes the pages)
//   pnpm -C apps/marketing build:legal --check  (CI: fails if they are stale)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";
import { markdownEmailLinks } from "../../../packages/shared/src/markdownEmailLinks.ts";
import { legalDateWords } from "../../../packages/shared/src/legal/legal-shown-text.ts";
import { localeOf } from "../../../packages/shared/src/i18n/languages.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const legal = join(repo, "docs/legal");
const out = resolve(here, "../public");

// "Last updated": the day each document's text last really changed, kept in one place
// (packages/shared/src/legal/last-changed.json, stamped by scripts/legal-last-changed.mjs).
const LAST_CHANGED = JSON.parse(readFileSync(join(repo, "packages/shared/src/legal/last-changed.json"), "utf8"));
export function lastUpdated(src, lang) {
  const day = LAST_CHANGED[src]?.date;
  if (!day) throw new Error(`no "Last updated" date for ${src}: run node scripts/legal-last-changed.mjs`);
  return legalDateWords(day, localeOf(lang));
}
const CONTACT = "hello@opalswift.com";

export const PAGES = [
  { slug: "terms", src: "01-platform-terms", title: { en: "Terms of Service", he: "תנאי שימוש" } },
  { slug: "privacy", src: "04-opalswift-privacy-policy", title: { en: "Privacy Policy", he: "מדיניות פרטיות" } },
  { slug: "accessibility", src: "06-accessibility-statement.opalswift", title: { en: "Accessibility Statement", he: "הצהרת נגישות" } },
];

// docs/legal file (without .he/.en) → site path. Anything else becomes plain text.
const LINKS = Object.fromEntries(PAGES.map((p) => [p.src, `/${p.slug}`]));

// The only placeholders filled in: the contact email and the date on the
// "Last updated" line. Everything else stays marked "to be completed".
const FILL = {
  en: { "SUPPORT EMAIL": CONTACT, "LEGAL NOTICES EMAIL": CONTACT, "PRIVACY EMAIL": CONTACT, EMAIL: CONTACT },
  he: { 'דוא"ל תמיכה': CONTACT, 'דוא"ל להודעות משפטיות': CONTACT, 'דוא"ל פרטיות': CONTACT, 'דוא"ל': CONTACT },
};
const LAST_UPDATED = { en: /^(Last updated:\s*)\[\[DATE\]\]/m, he: /^(עדכון אחרון:\s*)\[\[תאריך\]\]/m };

const marked = new Marked({ gfm: true, async: false }, markdownEmailLinks);

const escapeHtml = (s) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function convert(md, lang, src) {
  let text = md.replace(/\r\n/g, "\n");
  // Internal header: the leading quote block.
  text = text.replace(/^(?:>.*\n)+\s*/, "");
  // Drafting notes: everything from the last horizontal rule.
  const hr = text.lastIndexOf("\n---\n");
  if (hr !== -1) text = text.slice(0, hr) + "\n";
  // "Last updated" date.
  if (src) text = text.replace(LAST_UPDATED[lang], `$1${lastUpdated(src, lang)}`);
  // Placeholders.
  const todo = [];
  text = text.replace(/\[\[([^\]]+)\]\]/g, (_, key) => {
    const k = key.trim();
    if (FILL[lang][k]) return `[${FILL[lang][k]}](mailto:${FILL[lang][k]})`;
    todo.push(k);
    return `<mark class="tbc" title="${lang === "he" ? "יושלם" : "To be completed"}">${escapeHtml(k)}</mark>`;
  });
  // Links between legal docs.
  text = text.replace(/\[([^\]]+)\]\(([\w.-]+)\.(?:he|en)\.md\)/g, (_, label, file) =>
    LINKS[file] ? `[${label}](${LINKS[file]})` : label,
  );
  const leftover = text.match(/\]\([^)]*\.md\)/);
  if (leftover) throw new Error(`unconverted link to a .md file: ${leftover[0]}`);
  return { html: marked.parse(text), todo };
}

function page({ slug, title }, docs) {
  const skin = JSON.stringify({ he: title.he, en: title.en });
  const banner = {
    he: 'חלקים <mark class="tbc">מסומנים כך</mark> עדיין יושלמו.',
    en: 'Parts <mark class="tbc">marked like this</mark> are still to be completed.',
  };
  const article = (lang) => `<article class="doc" lang="${lang}" dir="${lang === "he" ? "rtl" : "ltr"}">
${docs[lang].todo.length ? `<p class="tbc-note" role="note">${banner[lang]}</p>\n` : ""}${docs[lang].html}</article>`;
  return `<!DOCTYPE html>
<!-- Generated by apps/marketing/scripts/build-legal.mjs from docs/legal. Do not edit by hand. -->
<html lang="he" dir="rtl">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>${title.en} · ${title.he} — OpalSwift</title>
<meta name="description" content="OpalSwift ${title.en}"/>
<link rel="icon" type="image/png" href="/favicon-64.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Rubik:wght@400;500;600;700;800&family=Heebo:wght@400;500;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/legal.css">
<link rel="stylesheet" href="/base.css">
</head>
<body>
<div class="skip-links" role="navigation" data-he-label="קיצורי דרך" data-en-label="Shortcuts" aria-label="קיצורי דרך"><a href="#${slug}" data-he="דילוג לתוכן הראשי" data-en="Skip to main content">דילוג לתוכן הראשי</a><a href="/accessibility" data-he="הצהרת נגישות" data-en="Accessibility statement">הצהרת נגישות</a></div>
<nav id="opal-nav"></nav>
<script>window.OPAL_SKIN=${skin};</script>
<script src="/topbar.js"></script>
<main class="wrap legal" id="${slug}" tabindex="-1">
<div class="back-bar"><a class="back-link" href="/" data-he="← לדף הבית" data-en="← Home">← לדף הבית</a></div>
${article("he")}
${article("en")}
</main>
<footer>
  <div class="wrap foot-in">
    <span>© 2026 OpalSwift</span>
  </div>
  <div class="foot-legal" style="text-align:center;padding:14px 0 0;font-size:14px"><a href="/terms" style="color:inherit" data-he="תנאי שימוש" data-en="Terms">תנאי שימוש</a> · <a href="/privacy" style="color:inherit" data-he="פרטיות" data-en="Privacy">פרטיות</a> · <a href="/accessibility" style="color:inherit" data-he="הצהרת נגישות" data-en="Accessibility statement">הצהרת נגישות</a> · <a href="/about" style="color:inherit" data-he="אודות ויצירת קשר" data-en="About and contact">אודות ויצירת קשר</a></div>
  <div class="foot-signin" style="text-align:center;padding:14px 0 0;font-size:14px"><a href="https://app.opalswift.com" style="color:inherit" data-he="כניסה לחשבון" data-en="Sign in to your account">כניסה לחשבון</a></div>
</footer>
</body>
</html>
`;
}

export function build() {
  const result = {};
  for (const p of PAGES) {
    const docs = {};
    for (const lang of ["he", "en"]) {
      const file = join(legal, `${p.src}.${lang}.md`);
      if (!existsSync(file)) throw new Error(`missing ${file}`);
      docs[lang] = convert(readFileSync(file, "utf8"), lang, p.src);
    }
    result[p.slug] = { html: page(p, docs), todo: docs };
  }
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  const pages = build();
  let stale = 0;
  for (const [slug, { html, todo }] of Object.entries(pages)) {
    const file = join(out, `${slug}.html`);
    const current = existsSync(file) ? readFileSync(file, "utf8") : "";
    if (check) {
      if (current !== html) {
        console.error(`::error::public/${slug}.html is out of date with docs/legal. Run: pnpm -C apps/marketing build:legal`);
        stale++;
      }
    } else if (current !== html) {
      writeFileSync(file, html);
      console.log(`wrote public/${slug}.html`);
    }
    console.log(`${slug}: to be completed — en ${todo.en.todo.length}, he ${todo.he.todo.length}`);
  }
  if (stale) process.exit(1);
}
