#!/usr/bin/env node
// Builds the opalswift.com blog from apps/marketing/blog at deploy time.
//
// Source (in git):
//   blog/authors.mjs                  the authors (pen names and the founder) and their time slots
//   blog/posts/<slug>/he.md, en.md    one article, both languages, same slug
//   blog/posts/<slug>/cover.png       its cover picture (never a person)
//   blog/posts/<slug>/notes.md        optional, NEVER published: lawyer/accountant
//                                     notes, [[LAWYER: confirm]] marks, row numbers
//
// Output (not in git, written only by the deploy):
//   public/blog.html, public/blog/<slug>.html, public/blog/authors/<id>.html   Hebrew
//   public/en/blog.html, public/en/blog/...                                    English
//   The front page is blog.html, not blog/index.html: Cloudflare Pages serves
//   blog.html at /blog, but answers /blog with a redirect to /blog/ when the
//   page is blog/index.html, and Google lists such pages as "Page with redirect".
//   public/blog/covers/<slug>.png
//   public/blog/live.json                 the slugs that are built (read by the next scheduled run)
//   public/blog/file-posts.json           every Hebrew article, light fields, with its time (read by the live /blog)
//   public/blog/schedule.json             each blog page's address and the time it may first be shown
//   public/sitemap.xml gets the blog addresses added
//
// Every article is built, scheduled ones too, and the site shows each one from
// its publish time (Israel time) without another deploy: the Pages Functions
// (server/blog-schedule.js) answer 404 for a page whose time hasn't come and
// drop the parts of lists and the sitemap wrapped in <!--at:TIME-->...<!--/at-->
// until TIME. So an article goes live on time even when GitHub delays or drops
// a scheduled run (27 Dec 2026). Until there is any article, nothing is written.
//
//   node scripts/build-blog.mjs                 write every article (deploy)
//   node scripts/build-blog.mjs --check         validate every article, write nothing (CI)
//   node scripts/build-blog.mjs --missing-on=https://opalswift.com
//        compare the due articles with the live site's /blog/live.json and print
//        due=true if any is missing (scheduled deploy). However late the run is,
//        a missing article is published.
//   node scripts/build-blog.mjs --verify-live=https://opalswift.com
//        after a deploy: fail unless every due article is served in both languages
//   --now=2026-12-24T08:30:00+02:00             pretend it is that time (tests)
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, copyFileSync, appendFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";
import { markdownEmailLinks } from "../../../packages/shared/src/markdownEmailLinks.ts";
import { AUTHORS } from "../blog/authors.mjs";
import { SITE } from "./seo-source.mjs";
import { tableBox } from "../server/blog-markdown.js";

const here = dirname(fileURLToPath(import.meta.url));
export const BLOG = resolve(here, "../blog");
export const PUBLIC = resolve(here, "../public");
const LANGS = ["he", "en"];
const CONTACT = "hello@opalswift.com";
const marked = new Marked({ gfm: true, async: false }, markdownEmailLinks);

// Prices are not on the site until launch (owner, 23 Dec 2026). Set to true in
// the launch release, together with the site's price pages.
export const PRICES_ON_SITE = false;

// Payment and invoicing providers are never named on the marketing site (owner
// decision). Add a provider here when OpalSwift starts working with a new one.
// "Grow" and "Morning" are left out because they are everyday English words.
const PROVIDERS = [
  "YPay", "UPay", "Takbull", "Meshulam", "Green Invoice", "iCount", "Invoice4U",
  "Tranzila", "Cardcom", "PayPlus", "PayBox", "Bit", "Isracard",
  "וואי פיי", "יו פיי", "טקבול", "משולם", "חשבונית ירוקה", "אייקאונט", "טרנזילה", "קארדקום", "פייבוקס", "ביט",
];
const word = (w) => /^[\x00-\x7f]+$/.test(w)
  ? new RegExp(`\\b${w.replace(/ /g, "\\s+")}\\b`)
  : new RegExp(`(?<![\\u0590-\\u05FF])${w.replace(/ /g, "\\s+")}(?![\\u0590-\\u05FF])`);
const PROVIDER_RES = PROVIDERS.map((p) => [p, word(p)]);
const PRICE_RE = /₪|\bNIS\b|\bshekels?\b|ש["״׳']ח|(?<![\u0590-\u05FF])שקל/i;
const EMOJI_RE = /\p{Extended_Pictographic}/u;

const T = {
  he: {
    dir: "rtl", blog: "בלוג", title: "הבלוג של OpalSwift", home: "דף הבית",
    intro: "מדריכים ורעיונות לסטודיואים ולעצמאים בישראל: לקבל תשלום בזמן, הרשמה, הצעות מחיר וניהול השבוע.",
    minutes: (n) => (n === 1 ? "דקת קריאה אחת" : `${n} דקות קריאה`), by: "מאת", other: "English", sources: "מקורות",
    authors: "הכותבים", moreBy: (n) => `כל המאמרים של ${n}`,
    disclosure: (n) => `${n} הוא שם עט של צוות OpalSwift. המאמר נכתב בעזרת בינה מלאכותית, ואז נבדק עובדתית ונערך לפני הפרסום.`,
    disclosureF: (n) => `${n} היא שם עט של צוות OpalSwift. המאמר נכתב בעזרת בינה מלאכותית, ואז נבדק עובדתית ונערך לפני הפרסום.`,
    mistake: "מצאתם טעות? כתבו לנו ל־", cta: "רוצים לנסות את OpalSwift בעסק שלכם?", ctaText: "הצעות מחיר, הרשמות, מקדמות ותזכורות תשלום במקום אחד. 14 יום בחינם, בלי כרטיס אשראי.", ctaButton: "נסו בחינם", ctaLink: "איך זה עובד בתחום שלכם",
    updated: "עודכן", related: "עוד מאמרים",
    signin: "כניסה", terms: "תנאי שימוש", privacy: "פרטיות", access: "הצהרת נגישות", skip: "דילוג לתוכן הראשי", navLabel: "ראשי", shortcuts: "קיצורי דרך", about: "אודות ויצירת קשר",
  },
  en: {
    dir: "ltr", blog: "Blog", title: "The OpalSwift blog", home: "Home",
    intro: "Guides and ideas for studios and self-employed businesses in Israel: getting paid on time, sign-ups, quotes and running the week.",
    minutes: (n) => `${n} min read`, by: "By", other: "עברית", sources: "Sources",
    authors: "The writers", moreBy: (n) => `All articles by ${n}`,
    disclosure: (n) => `${n} is a pen name of the OpalSwift team. This article was drafted with AI's help, then fact-checked and edited before publishing.`,
    disclosureF: null,
    mistake: "Spotted a mistake? Tell us at ", cta: "Want to try OpalSwift in your business?", ctaText: "Quotes, sign-ups, deposits and payment reminders in one place. 14 days free, no card needed.", ctaButton: "Try it free", ctaLink: "See how it works in your field",
    updated: "Updated", related: "More articles",
    signin: "Sign in", terms: "Terms", privacy: "Privacy", access: "Accessibility statement", skip: "Skip to main content", navLabel: "Main", shortcuts: "Shortcuts", about: "About and contact",
  },
};
// Ruth is written about in the feminine in Hebrew.
const FEMININE_HE = new Set(["ruth"]);

// ── Israel time ──────────────────────────────────────────────────────────────
const israelParts = (d) => Object.fromEntries(
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(d).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]),
);
/** "2026-12-24 08:00" in Israel → the instant it happens (handles summer time). */
export function israelTime(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(text ?? "");
  if (!m) throw new Error(`publish must look like 2026-12-24 08:00 (Israel time), got "${text}"`);
  const [, y, mo, d, h, mi] = m.map(Number);
  const wanted = Date.UTC(y, mo - 1, d, h, mi);
  let t = wanted - 2 * 3600e3;
  for (let i = 0; i < 2; i++) {
    const p = israelParts(new Date(t));
    t += wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return new Date(t);
}
/** ISO 8601 with Israel's offset, e.g. 2026-12-24T08:00:00+02:00. */
export function isoIsrael(date) {
  const p = israelParts(date);
  const off = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - date.getTime()) / 60e3);
  const pad = (n) => String(Math.abs(n)).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:00${off >= 0 ? "+" : "-"}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}
const longDate = (date, lang) => new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { timeZone: "Asia/Jerusalem", day: "numeric", month: "long", year: "numeric" }).format(date);

// ── reading the articles ─────────────────────────────────────────────────────
/** Front matter between --- lines: `key: value`, one per line. */
export function parseArticle(text) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replace(/\r\n/g, "\n"));
  if (!m) throw new Error("missing front matter (--- key: value --- at the top)");
  const meta = {};
  for (const line of m[1].split("\n")) {
    if (!line.trim()) continue;
    const kv = /^([a-zA-Z]+):\s*(.*)$/.exec(line);
    if (!kv) throw new Error(`front matter line "${line}" is not key: value`);
    meta[kv[1]] = kv[2].trim().replace(/^"(.*)"$/, "$1");
  }
  return { meta, body: m[2].trim() + "\n" };
}

export function readPosts(dir = join(BLOG, "posts")) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => {
    const folder = join(dir, e.name);
    const post = { slug: e.name, folder, lang: {} };
    for (const lang of LANGS) {
      const file = join(folder, `${lang}.md`);
      if (existsSync(file)) post.lang[lang] = parseArticle(readFileSync(file, "utf8"));
    }
    return post;
  });
}

/** Every rule an article must pass before it may be published. Returns problems. */
export function validate(post) {
  const errs = [];
  const at = (msg) => errs.push(`blog/posts/${post.slug}: ${msg}`);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.slug)) at("folder name must be lower-case words with hyphens (it becomes the address)");
  for (const lang of LANGS) if (!post.lang[lang]) at(`${lang}.md is missing: every article goes up in Hebrew and English`);
  if (errs.length) return errs;
  const { he, en } = post.lang;
  for (const key of ["author", "publish"]) if (he.meta[key] !== en.meta[key]) at(`${key} must be the same in he.md and en.md`);
  const author = AUTHORS[he.meta.author];
  if (!author) at(`author "${he.meta.author}" is not in blog/authors.mjs`);
  try {
    israelTime(he.meta.publish);
    if (author?.slots && !author.slots.includes(he.meta.publish.slice(11))) at(`${he.meta.author} publishes at ${author.slots.join(", ")} Israel time, not ${he.meta.publish.slice(11)}`);
  } catch (e) { at(e.message); }
  if (he.meta.updated !== en.meta.updated) at("updated must be the same in he.md and en.md");
  if (he.meta.updated) {
    try {
      if (israelTime(he.meta.updated) < israelTime(he.meta.publish)) at("updated is before publish");
    } catch { at(`updated must look like 2026-12-24 08:00 (Israel time), got "${he.meta.updated}"`); }
  }
  if (!existsSync(join(post.folder, "cover.png"))) at("cover.png is missing");
  if ((he.meta.taxOrLegal || en.meta.taxOrLegal) === "true") {
    const notes = join(post.folder, "notes.md");
    if (!existsSync(notes) || !/AWAITING-LAWYER-REVIEW\.md.*\b[LA]\d+\b|\b[LA]\d+\b.*AWAITING-LAWYER-REVIEW\.md/s.test(readFileSync(notes, "utf8")))
      at("taxOrLegal articles need notes.md naming their item in docs/legal/AWAITING-LAWYER-REVIEW.md (e.g. \"item A4 in AWAITING-LAWYER-REVIEW.md\")");
  }
  for (const lang of LANGS) {
    const { meta, body } = post.lang[lang];
    const L = (msg) => at(`${lang}.md: ${msg}`);
    for (const key of ["title", "description", "coverAlt"]) if (!meta[key]) L(`${key} is missing`);
    if (meta.title && meta.title.length > 90) L("title is longer than 90 characters");
    if (meta.description && meta.description.length > 170) L("description is longer than 170 characters");
    if (lang === "he" && meta.title && !/[\u0590-\u05FF]/.test(meta.title)) L("Hebrew title has no Hebrew");
    const shown = [meta.title, meta.description, meta.coverAlt, body].join("\n");
    if (shown.includes("[[")) L("contains a [[...]] mark. Lawyer and accountant marks go in notes.md, never in the published text");
    for (const [name, re] of PROVIDER_RES) if (re.test(shown)) L(`names the provider "${name}": provider names are never on the website`);
    // A tax article may state official amounts (a turnover limit isn't our price).
    if (!PRICES_ON_SITE && he.meta.taxOrLegal !== "true" && PRICE_RE.test(shown)) L("mentions a price or shekels: prices stay off the site until launch");
    if (author?.noEmoji && EMOJI_RE.test(shown)) L(`${he.meta.author} never uses emojis`);
    if (author?.noExclamations && /!(?!\[)/.test(shown.replace(/\]\([^)]*\)/g, ""))) L(`${he.meta.author} never uses exclamation marks`);
    if (meta.ownStory !== "true") {
      const heading = lang === "he" ? "מקורות" : "Sources";
      const sec = body.split(new RegExp(`^## ${heading}\\s*$`, "m"))[1];
      if (!sec || !/\]\(https:\/\/[^)]+\)/.test(sec)) L(`needs a "## ${heading}" section with at least one https link a reader can open (or ownStory: true for our own story)`);
    }
    if (/\]\((?!https:\/\/|\/|mailto:)/.test(body)) L("links must be https://, site paths (/...) or mailto:");
    if (/^# /m.test(body)) L("don't use a # heading in the body: the title is the page's only top heading");
  }
  return errs;
}

// ── pages ────────────────────────────────────────────────────────────────────
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const base = (lang) => (lang === "he" ? "/blog" : "/en/blog");
const postUrl = (lang, slug) => `${base(lang)}/${slug}`;
const authorUrl = (lang, id) => `${base(lang)}/authors/${id}`;
const minutes = (body) => Math.max(1, Math.round(body.split(/\s+/).filter(Boolean).length / 200));
const disclosure = (lang, id) => {
  if (AUTHORS[id].disclosure) return AUTHORS[id].disclosure[lang];
  const name = AUTHORS[id].name[lang];
  return lang === "he" && FEMININE_HE.has(id) ? T.he.disclosureF(name) : T[lang].disclosure(name);
};

function shell({ lang, title, description, path, other, head = "", body }) {
  const t = T[lang];
  const alt = other ? `\n<link rel="alternate" hreflang="${lang}" href="${SITE}${path}"/>\n<link rel="alternate" hreflang="${lang === "he" ? "en" : "he"}" href="${SITE}${other}"/>\n<link rel="alternate" hreflang="x-default" href="${SITE}${lang === "he" ? path : other}"/>` : "";
  return `<!DOCTYPE html>
<!-- Generated by apps/marketing/scripts/build-blog.mjs from apps/marketing/blog. Do not edit by hand. -->
<html lang="${lang}" dir="${t.dir}">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}"/>
<link rel="canonical" href="${SITE}${path}"/>${alt}
<link rel="icon" type="image/png" href="/favicon-64.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Rubik:wght@600;700;800&family=Heebo:wght@400;500;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/blog.css">
<link rel="stylesheet" href="/base.css">
${head}<script src="/visit-tag.js" defer></script>
</head>
<body>
<div class="skip-links" role="navigation" aria-label="${t.shortcuts}"><a href="#main">${t.skip}</a><a href="/accessibility">${t.access}</a></div>
<header class="bar"><nav class="in" aria-label="${t.navLabel}">
  <a class="logo" href="/"><img src="/opalswift_color_final.svg" alt="" width="28" height="28">OpalSwift</a>
  <a class="nav on" href="${base(lang)}">${t.blog}</a>
  <span class="sp"></span>
  ${other ? `<a class="lang" href="${other}" hreflang="${lang === "he" ? "en" : "he"}" lang="${lang === "he" ? "en" : "he"}">${t.other}</a>` : ""}
  <a class="nav" href="https://app.opalswift.com">${t.signin}</a>
</nav></header>
<main class="wrap" id="main" tabindex="-1">
${body}
</main>
<footer><div class="in">
  <span>© ${new Date().getFullYear()} OpalSwift</span>
  <span><a href="/terms">${t.terms}</a> · <a href="/privacy">${t.privacy}</a> · <a href="/accessibility">${t.access}</a> · <a href="/about">${t.about}</a></span>
</div></footer>
</body>
</html>
`;
}

/** Wraps part of a page so the live site shows it only from `at` (server/blog-schedule.js). */
export const fromTime = (at, html) => `<!--at:${at.toISOString()}-->${html}<!--/at-->`;
const firstAt = (posts) => new Date(Math.min(...posts.map((p) => +p.at)));
const byAuthor = (lang, id, posts) => posts.filter((p) => p.lang[lang].meta.author === id);

const card = (lang, p) => fromTime(p.at, cardHtml(lang, p));

function cardHtml(lang, p) {
  const a = p.lang[lang];
  const id = a.meta.author;
  return `<a class="card" href="${postUrl(lang, p.slug)}">
  <img src="/blog/covers/${p.slug}.png" alt="${esc(a.meta.coverAlt)}" loading="lazy" width="1200" height="630">
  <span class="b"><span class="who">${esc(AUTHORS[id].name[lang])}</span>
  <span class="h">${esc(a.meta.title)}</span>
  <span class="meta"><time datetime="${isoIsrael(p.at)}">${longDate(p.at, lang)}</time> · ${T[lang].minutes(minutes(a.body))}</span></span>
</a>`;
}

function indexPage(lang, posts) {
  const t = T[lang];
  const writers = Object.keys(AUTHORS).filter((id) => posts.some((p) => p.lang[lang].meta.author === id));
  return shell({
    lang, title: t.title, description: t.intro, path: base(lang), other: base(lang === "he" ? "en" : "he"),
    body: `<section class="hero"><h1>${t.title}</h1><p>${t.intro}</p>
<p class="chips">${writers.map((id) => fromTime(firstAt(byAuthor(lang, id, posts)), `<a class="chip" href="${authorUrl(lang, id)}">${esc(AUTHORS[id].name[lang])}</a>`)).join(" ")}</p></section>
<section class="grid">
${posts.map((p) => card(lang, p)).join("\n")}
</section>`,
  });
}

function authorPage(lang, id, posts) {
  const t = T[lang];
  const a = AUTHORS[id];
  const mine = posts.filter((p) => p.lang[lang].meta.author === id);
  return shell({
    lang, title: `${a.name[lang]} | ${t.title}`, description: a.bio[lang], path: authorUrl(lang, id), other: authorUrl(lang === "he" ? "en" : "he", id),
    body: `<p class="crumb"><a href="${base(lang)}">${t.blog}</a></p>
<section class="hero"><h1>${esc(a.name[lang])}</h1><p>${esc(a.bio[lang])}</p></section>
<section class="grid">
${mine.map((p) => card(lang, p)).join("\n")}
</section>`,
  });
}

/**
 * Up to 3 other articles to read next: the ones named in `related` first, then
 * the newest. Only articles already live at build time, so the Hebrew and
 * English pages never show one before its time.
 */
export function relatedTo(p, posts, now = new Date(), want = 3) {
  const live = posts.filter((o) => o.slug !== p.slug && o.at <= now);
  const named = (p.lang.he.meta.related ?? "").split(",").map((s) => live.find((o) => o.slug === s.trim())).filter(Boolean);
  return [...new Set([...named, ...live])].slice(0, want);
}

function articlePage(lang, p, related = []) {
  const t = T[lang];
  const { meta, body } = p.lang[lang];
  const id = meta.author;
  const name = AUTHORS[id].name[lang];
  const path = postUrl(lang, p.slug);
  const other = postUrl(lang === "he" ? "en" : "he", p.slug);
  const image = `${SITE}/blog/covers/${p.slug}.png`;
  const updated = meta.updated ? israelTime(meta.updated) : null;
  const crumbs = {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: [[t.home, "/"], [t.blog, base(lang)], [meta.title, path]]
      .map(([label, to], i) => ({ "@type": "ListItem", position: i + 1, name: label, item: `${SITE}${to}` })),
  };
  const ld = {
    "@context": "https://schema.org", "@type": "BlogPosting", headline: meta.title, description: meta.description,
    inLanguage: lang, image, datePublished: isoIsrael(p.at), dateModified: isoIsrael(updated ?? p.at), mainEntityOfPage: `${SITE}${path}`,
    author: { "@type": "Person", name, url: `${SITE}${authorUrl(lang, id)}`, description: AUTHORS[id].bio[lang] },
    publisher: { "@type": "Organization", name: "OpalSwift", url: SITE, logo: { "@type": "ImageObject", url: `${SITE}/opalswift_gemstone_final.png` } },
  };
  const head = [
    `<meta property="og:type" content="article"/>`, `<meta property="og:site_name" content="OpalSwift"/>`,
    `<meta property="og:title" content="${esc(meta.title)}"/>`, `<meta property="og:description" content="${esc(meta.description)}"/>`,
    `<meta property="og:url" content="${SITE}${path}"/>`, `<meta property="og:image" content="${image}"/>`,
    `<meta property="og:image:width" content="1200"/>`, `<meta property="og:image:height" content="630"/>`,
    `<meta property="article:published_time" content="${isoIsrael(p.at)}"/>`,
    ...(updated ? [`<meta property="article:modified_time" content="${isoIsrael(updated)}"/>`] : []),
    `<meta name="twitter:card" content="summary_large_image"/>`,
    ...[ld, crumbs].map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`), "",
  ].join("\n");
  const html = marked.parse(body)
    .replace(/<a href="(https:\/\/[^"]+)"/g, '<a href="$1" rel="noopener"')
    .replace(/<table>[\s\S]*?<\/table>/g, (table) => tableBox(table, lang));
  return shell({
    lang, title: `${meta.title} | OpalSwift`, description: meta.description, path, other, head,
    body: `<article class="art">
<p class="crumb"><a href="${base(lang)}">${t.blog}</a> › <a href="${authorUrl(lang, id)}">${esc(name)}</a></p>
<img class="cover" src="/blog/covers/${p.slug}.png" alt="${esc(meta.coverAlt)}" width="1200" height="630">
<h1>${esc(meta.title)}</h1>
<p class="byline">${t.by} <a href="${authorUrl(lang, id)}">${esc(name)}</a> · <time datetime="${isoIsrael(p.at)}">${longDate(p.at, lang)}</time>${updated ? ` · ${t.updated} <time datetime="${isoIsrael(updated)}">${longDate(updated, lang)}</time>` : ""} · ${t.minutes(minutes(body))}</p>
${html}
<section class="join" aria-labelledby="join-title">
<h2 id="join-title">${t.cta}</h2>
<p>${t.ctaText}</p>
<div class="hero-cta"><a class="btn btn-primary" href="https://app.opalswift.com/signup?from=blog&amp;lang=${lang}">${t.ctaButton}</a></div>
<p class="join-more"><a href="/skins">${t.ctaLink}</a></p>
</section>
<script src="/start-box.js" defer></script>
<p class="how">${esc(disclosure(lang, id))} ${t.mistake}<a href="mailto:${CONTACT}">${CONTACT}</a>.</p>
</article>
${related.length ? `<section class="related"><h2>${t.related}</h2><div class="grid">${related.map((o) => cardHtml(lang, o)).join("\n")}</div></section>` : ""}`,
  });
}

// ── build ────────────────────────────────────────────────────────────────────
/** The articles due at `now`, newest first, after checking every article. */
export function duePosts(posts, now = new Date(8.64e15)) {
  const problems = posts.flatMap(validate);
  const slugs = new Set(posts.map((p) => p.slug));
  for (const p of posts) for (const s of (p.lang.he?.meta.related ?? "").split(",").map((x) => x.trim()).filter(Boolean))
    if (!slugs.has(s)) problems.push(`blog/posts/${p.slug}: related article "${s}" doesn't exist`);
  if (problems.length) throw new Error(`blog articles have problems:\n- ${problems.join("\n- ")}`);
  return posts.map((p) => ({ ...p, at: israelTime(p.lang.he.meta.publish) }))
    .filter((p) => p.at <= now)
    .sort((a, b) => b.at - a.at || a.slug.localeCompare(b.slug));
}

/** Every page of the blog for these articles: { "blog.html": html, ... }. */
export function render(due, now = new Date()) {
  const files = {};
  if (!due.length) return files;
  for (const lang of LANGS) {
    const dir = lang === "he" ? "blog" : "en/blog";
    files[`${dir}.html`] = indexPage(lang, due);
    for (const id of Object.keys(AUTHORS)) if (due.some((p) => p.lang[lang].meta.author === id)) files[`${dir}/authors/${id}.html`] = authorPage(lang, id, due);
    for (const p of due) files[`${dir}/${p.slug}.html`] = articlePage(lang, p, relatedTo(p, due, now));
  }
  return files;
}

/** What the deploy publishes as /blog/live.json: the built slugs, sorted. */
export function liveManifest(due) {
  return `${JSON.stringify({ slugs: due.map((p) => p.slug).sort() })}\n`;
}

/**
 * What the deploy publishes as /blog/file-posts.json: light fields of every
 * Hebrew article with its time (the live blog lists each from that time), so the live blog (server/blog-store.js) can list them with
 * the posts the blog app sends.
 */
export function filePostsManifest(due) {
  const posts = due.map((p) => {
    const m = p.lang.he.meta;
    return { slug: p.slug, title: m.title, excerpt: m.description, cover: `/blog/covers/${p.slug}.png`, cover_alt: m.coverAlt, published_at: p.at.toISOString() };
  });
  return `${JSON.stringify({ posts })}\n`;
}

/** Due articles that the live site doesn't have yet (live.json missing = none live). */
export function missingFrom(due, liveJson) {
  let live = [];
  try { live = JSON.parse(liveJson ?? "").slugs ?? []; } catch { live = []; }
  return due.filter((p) => !live.includes(p.slug));
}

const HOUR = 3600e3;
// More than this after its time, a missing article means an earlier scheduled
// run was delayed, dropped or failed: the run publishes it and warns.
export const OVERDUE_HOURS = 2;
async function fetchText(url) {
  try {
    const res = await fetch(`${url}?t=${Date.now()}`, { headers: { "cache-control": "no-cache" } });
    return { status: res.status, text: res.status === 200 ? await res.text() : "" };
  } catch (e) {
    return { status: 0, text: "" }; // unreachable counts as missing: deploying again is harmless
  }
}

/** The blog's addresses, for the sitemap. */
export function blogUrls(files) {
  return Object.keys(files).map((f) => `${SITE}/${f.replace(/\.html$/, "")}`);
}

/**
 * What the deploy publishes as /blog/schedule.json: each blog page's address
 * and the time it may first be shown (an article: its time; an author page:
 * that author's first article; a front page: the first article).
 */
export function schedule(posts) {
  const pages = {};
  if (!posts.length) return pages;
  for (const lang of LANGS) {
    pages[base(lang)] = firstAt(posts).toISOString();
    for (const id of Object.keys(AUTHORS)) {
      const mine = byAuthor(lang, id, posts);
      if (mine.length) pages[authorUrl(lang, id)] = firstAt(mine).toISOString();
    }
    for (const p of posts) pages[postUrl(lang, p.slug)] = p.at.toISOString();
  }
  return pages;
}

export function write(due, out = PUBLIC) {
  for (const d of ["blog", "blog.html", "en"]) rmSync(join(out, d), { recursive: true, force: true });
  const files = render(due);
  for (const [rel, html] of Object.entries(files)) {
    mkdirSync(dirname(join(out, rel)), { recursive: true });
    writeFileSync(join(out, rel), html);
  }
  if (!due.length) return files;
  mkdirSync(join(out, "blog/covers"), { recursive: true });
  for (const p of due) copyFileSync(join(p.folder, "cover.png"), join(out, "blog/covers", `${p.slug}.png`));
  writeFileSync(join(out, "blog/live.json"), liveManifest(due));
  writeFileSync(join(out, "blog/file-posts.json"), filePostsManifest(due));
  const when = schedule(due);
  writeFileSync(join(out, "blog/schedule.json"), `${JSON.stringify({ pages: when })}\n`);
  const sitemap = join(out, "sitemap.xml");
  // An article's line says when it was published or last really changed (`updated`), so Google
  // knows which pages to read again. Google uses <lastmod> only while it is accurate, so pages
  // whose last change we don't record (lists, author pages) have none:
  // https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
  const changed = new Map(due.flatMap((p) => LANGS.map((lang) =>
    [`${SITE}${postUrl(lang, p.slug)}`, isoIsrael(p.lang[lang].meta.updated ? israelTime(p.lang[lang].meta.updated) : p.at)])));
  if (existsSync(sitemap)) {
    const lines = blogUrls(files).map((u) => {
      const at = when[u.slice(SITE.length)];
      const line = `  <url><loc>${u}</loc>${changed.has(u) ? `<lastmod>${changed.get(u)}</lastmod>` : ""}</url>`;
      return at ? fromTime(new Date(at), line) : line;
    }).join("\n");
    writeFileSync(sitemap, readFileSync(sitemap, "utf8").replace("</urlset>", `${lines}\n</urlset>`));
  }
  return files;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}`))?.split("=")[1];
  const now = arg("now") ? new Date(arg("now")) : new Date();
  const posts = readPosts();
  const due = duePosts(posts, now); // throws (exit 1) on any problem
  if (process.argv.includes("--check")) {
    console.log(`blog: ${posts.length} article(s) checked, ${due.length} live now, ${posts.length - due.length} scheduled`);
  } else if (arg("missing-on")) {
    const site = arg("missing-on").replace(/\/$/, "");
    const { text } = await fetchText(`${site}/blog/live.json`);
    const missing = missingFrom(due, text);
    const overdue = missing.filter((p) => (now - p.at) / HOUR > OVERDUE_HOURS);
    for (const p of overdue) console.log(`::warning::blog article ${p.slug} was due ${((now - p.at) / HOUR).toFixed(1)} hours ago and is not live yet; publishing it now`);
    console.log(missing.length ? `missing on ${site}: ${missing.map((p) => p.slug).join(", ")}` : `all ${due.length} due article(s) are live`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${missing.length ? "true" : "false"}\noverdue=${overdue.length ? "true" : "false"}\n`);
  } else if (arg("verify-live")) {
    const site = arg("verify-live").replace(/\/$/, "");
    let problems = [];
    for (let attempt = 0; attempt < 9; attempt++) {
      problems = [];
      if (due.length && missingFrom(due, (await fetchText(`${site}/blog/live.json`)).text).length) problems.push("/blog/live.json does not list every due article");
      for (const p of due) for (const path of [`/blog/${p.slug}`, `/en/blog/${p.slug}`]) {
        const { status } = await fetchText(`${site}${path}`);
        if (status !== 200) problems.push(`${path} → ${status}`);
      }
      if (!problems.length) break;
      await new Promise((r) => setTimeout(r, 10e3));
    }
    if (problems.length) {
      for (const m of problems) console.log(`::error::blog not live: ${m}`);
      process.exit(1);
    }
    console.log(`all ${due.length} due blog article(s) are live on ${site}`);
  } else {
    // Every article, scheduled ones too: the live site shows each from its time.
    const files = write(duePosts(posts));
    console.log(`blog: wrote ${Object.keys(files).length} page(s) for ${posts.length} article(s): ${due.length} live now, ${posts.length - due.length} shown from their time`);
  }
}
