// The live Hebrew blog's pages (/blog, /blog/<slug>, /blog/category/<name>),
// rendered on each request by the Pages Functions in functions/blog. Same
// header, footer, colours and fonts as the generated blog pages
// (scripts/build-blog.mjs) and public/blog.css.
import { esc, renderArticle, withContents, cleanHtml } from "./blog-markdown.js";

export const SITE = "https://opalswift.com";
const LANG = "he";

// The site's main call to action, in the blog's language. Must stay the same
// as the home page's header button (test/blog-pages.test.mjs checks it), so
// it changes with the site, e.g. when paid plans open.
export const SITE_CTA = { text: "נסו בחינם", url: "https://app.opalswift.com/create-studio" };

export const T = {
  blog: "בלוג", title: "הבלוג של OpalSwift", home: "דף הבית",
  intro: "מדריכים ורעיונות לסטודיואים ולעצמאים בישראל: לקבל תשלום בזמן, הרשמה, הצעות מחיר וניהול השבוע.",
  minutes: (n) => (n === 1 ? "דקת קריאה אחת" : `${n} דקות קריאה`),
  page: (n) => `עמוד ${n}`, prev: "הקודם", next: "הבא", pagination: "עמודים",
  all: "הכול", categories: "נושאים", category: "נושא", related: "עוד מאמרים", faq: "שאלות נפוצות",
  updated: "עודכן", published: "פורסם", by: "מאת",
  ctaTitle: "רוצים לנהל את העסק בפחות זמן?", ctaText: "OpalSwift מרכז הרשמה, תשלומים, קבלות ותזכורות במקום אחד.",
  signin: "כניסה", terms: "תנאי שימוש", privacy: "פרטיות", access: "הצהרת נגישות", skip: "דילוג לתוכן הראשי", navLabel: "ראשי", shortcuts: "קיצורי דרך", about: "אודות ויצירת קשר",
  other: "English", notFound: "העמוד לא נמצא", notFoundText: "אולי הכתובת השתנתה. אפשר לחזור לבלוג.",
};

export const blogPath = (slug) => `/blog/${slug}`;
/** A category's address, encoded once. */
export const categoryPath = (cat) => `/blog/category/${encodeURIComponent(cat)}`;
export const pageHref = (basePath, n) => (n <= 1 ? basePath : `${basePath}?page=${n}`);

const dateFmt = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "long", year: "numeric" });
export const longDate = (iso) => dateFmt.format(new Date(iso));

/** The card copy of a cover: "-card" before the extension (query string kept). */
export function cardUrl(cover) {
  if (!cover) return "";
  const [path, q] = String(cover).split("?");
  const card = path.replace(/(\.[a-z0-9]+)$/i, "-card$1");
  return q ? `${card}?${q}` : card;
}

const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;

function crumbsLd(items) {
  return {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${SITE}${path}` })),
  };
}

/** The bottom bar (only when the setting is on and complete). */
export function stickyBar(value) {
  const v = value && typeof value === "object" ? value : null;
  const text = typeof v?.text === "string" ? v.text.trim() : "";
  const url = typeof v?.url === "string" ? v.url.trim() : "";
  if (!v || v.enabled !== true || !text || !/^https?:\/\//i.test(url)) return "";
  return `<div class="sbar" id="sbar" hidden data-lang="${LANG}"><div class="in">
  <img src="/opalswift_color_final.svg" alt="" width="24" height="24" class="sbar-logo">
  <a class="btn btn-primary sbar-btn" href="${esc(url)}">${esc(text)}</a>
</div></div>`;
}

export function shell({ title, description, path, head = "", body, bar = "", alternate = false }) {
  const alt = alternate
    ? `\n<link rel="alternate" hreflang="he" href="${SITE}/blog"/>\n<link rel="alternate" hreflang="en" href="${SITE}/en/blog"/>\n<link rel="alternate" hreflang="x-default" href="${SITE}/blog"/>`
    : "";
  return `<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover"/>
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}"/>
<link rel="canonical" href="${SITE}${path}"/>${alt}
<meta name="zippy-bar" content="db">
<link rel="icon" type="image/png" href="/favicon-64.png">
<link rel="preload" href="/fonts/heebo-hebrew-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/rubik-hebrew-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/fonts/blog-he.css">
<link rel="stylesheet" href="/blog.css">
<link rel="stylesheet" href="/base.css">
<link rel="alternate" type="application/rss+xml" title="${esc(T.title)}" href="${SITE}/blog/rss.xml">
${head}<script src="/visit-tag.js" defer></script>
<script src="/blog.js" defer></script>
</head>
<body>
<div class="skip-links" role="navigation" aria-label="${T.shortcuts}"><a href="#main">${T.skip}</a><a href="/accessibility">${T.access}</a></div>
<header class="bar"><nav class="in" aria-label="${T.navLabel}">
  <a class="logo" href="/"><img src="/opalswift_color_final.svg" alt="" width="28" height="28">OpalSwift</a>
  <a class="nav on" href="/blog">${T.blog}</a>
  <span class="sp"></span>
  <a class="lang" href="/en/blog" hreflang="en" lang="en">${T.other}</a>
  <a class="nav" href="https://app.opalswift.com">${T.signin}</a>
</nav></header>
<main class="wrap" id="main" tabindex="-1">
${body}
</main>
<footer><div class="in">
  <span>© ${new Date().getFullYear()} OpalSwift</span>
  <span><a href="/blog">${T.blog}</a> · <a href="/terms">${T.terms}</a> · <a href="/privacy">${T.privacy}</a> · <a href="/accessibility">${T.access}</a> · <a href="/about">${T.about}</a></span>
</div></footer>
${bar}
</body>
</html>
`;
}

/** One card. App posts show the "-card" copy (falls back to the cover in blog.js). */
export function card(p, i) {
  const first = i === 0;
  const load = first ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
  const alt = esc(p.file ? p.cover_alt || p.title : p.cover_image_alt || p.title);
  let img = "";
  if (p.file && p.cover) {
    img = `<img src="${esc(p.cover)}" alt="${alt}" ${load} decoding="async" width="1200" height="630">`;
  } else if (p.cover_image_url) {
    img = `<img src="${esc(cardUrl(p.cover_image_url))}" data-full="${esc(p.cover_image_url)}" alt="${alt}" ${load} decoding="async" width="640" height="360">`;
  }
  return `<a class="card${p.file ? "" : " app"}" href="${blogPath(p.slug)}">
  ${img}
  <span class="b">${p.category ? `<span class="who">${esc(p.category)}</span>` : ""}
  <span class="h">${esc(p.title)}</span>
  <span class="meta"><time datetime="${esc(p.published_at)}">${longDate(p.published_at)}</time></span></span>
</a>`;
}

/**
 * Numbered page links: first, last, the current page's neighbours, and with
 * many pages a link every 5 pages. Real links, landing on #posts.
 */
export function pageNumbers(current, count) {
  const set = new Set([1, count, current - 1, current, current + 1]);
  if (count > 15) for (let n = 5; n < count; n += 5) set.add(n);
  return [...set].filter((n) => n >= 1 && n <= count).sort((a, b) => a - b);
}

export function pagination(basePath, current, count) {
  if (count <= 1) return "";
  const href = (n) => `${pageHref(basePath, n)}#posts`;
  const parts = [];
  if (current > 1) parts.push(`<a class="pg prev" rel="prev" href="${href(current - 1)}">${T.prev}</a>`);
  let last = 0;
  for (const n of pageNumbers(current, count)) {
    if (n - last > 1) parts.push(`<span class="gap" aria-hidden="true">…</span>`);
    parts.push(n === current
      ? `<span class="pg cur" aria-current="page">${n}</span>`
      : `<a class="pg" href="${href(n)}" aria-label="${T.page(n)}">${n}</a>`);
    last = n;
  }
  if (current < count) parts.push(`<a class="pg next" rel="next" href="${href(current + 1)}">${T.next}</a>`);
  return `<nav class="pages" aria-label="${T.pagination}">${parts.join("")}</nav>`;
}

function listHead(basePath, page, count, posts, crumbs) {
  const tags = [];
  if (page > 1) tags.push(`<link rel="prev" href="${SITE}${pageHref(basePath, page - 1)}"/>`);
  if (page < count) tags.push(`<link rel="next" href="${SITE}${pageHref(basePath, page + 1)}"/>`);
  tags.push(jsonLd({
    "@context": "https://schema.org", "@type": "CollectionPage", name: T.title, url: `${SITE}${pageHref(basePath, page)}`, inLanguage: LANG,
    mainEntity: { "@type": "ItemList", itemListElement: posts.map((p, i) => ({ "@type": "ListItem", position: (page - 1) * 12 + i + 1, url: `${SITE}${blogPath(p.slug)}`, name: p.title })) },
  }));
  tags.push(jsonLd(crumbsLd(crumbs)));
  return `${tags.join("\n")}\n`;
}

function chips(cats, active) {
  if (!cats.length) return "";
  return `<nav class="chips" aria-label="${T.categories}"><a class="chip${active ? "" : " on"}" href="/blog"${active ? "" : ' aria-current="page"'}>${T.all}</a>${cats.map((c) =>
    `<a class="chip${c === active ? " on" : ""}" href="${categoryPath(c)}"${c === active ? ' aria-current="page"' : ""}>${esc(c)}</a>`).join("")}</nav>`;
}

/** /blog and /blog?page=N. */
export function indexPage({ posts, page, pageCount, cats, bar }) {
  const path = pageHref("/blog", page);
  const title = page > 1 ? `${T.title} — ${T.page(page)}` : T.title;
  return shell({
    title, description: T.intro, path, alternate: page === 1, bar,
    head: listHead("/blog", page, pageCount, posts, [[T.home, "/"], [T.blog, "/blog"]]),
    body: `<section class="hero"><h1>${T.title}</h1><p>${T.intro}</p></section>
${chips(cats, null)}
<section class="grid" id="posts">
${posts.map(card).join("\n")}
</section>
${pagination("/blog", page, pageCount)}`,
  });
}

/** /blog/category/<name> and its pages. */
export function categoryPage({ category, posts, page, pageCount, cats, bar }) {
  const basePath = categoryPath(category);
  const path = pageHref(basePath, page);
  const name = `${T.category}: ${category}`;
  const title = page > 1 ? `${name} | ${T.title} — ${T.page(page)}` : `${name} | ${T.title}`;
  return shell({
    title, description: `${T.title}: ${category}`, path, bar,
    head: listHead(basePath, page, pageCount, posts, [[T.home, "/"], [T.blog, "/blog"], [category, basePath]]),
    body: `<p class="crumb"><a href="/blog">${T.blog}</a> › ${esc(category)}</p>
<section class="hero"><h1>${esc(category)}</h1></section>
${chips(cats, category)}
<section class="grid" id="posts">
${posts.map(card).join("\n")}
</section>
${pagination(basePath, page, pageCount)}`,
  });
}

function faqBlock(faq) {
  const items = (Array.isArray(faq) ? faq : []).filter((f) => f && f.question && f.answer);
  if (!items.length) return "";
  return `<section class="faq"><h2 id="faq">${T.faq}</h2>${items.map((f) =>
    `<details><summary>${esc(f.question)}</summary><div>${esc(f.answer).replace(/\n/g, "<br>")}</div></details>`).join("")}</section>`;
}

/** /blog/<slug> for a post the app sent. */
export function postPage({ post, related, bar }) {
  const path = blogPath(post.slug);
  const title = post.meta_title || post.title;
  const description = post.meta_description || post.excerpt || T.intro;
  const cover = post.cover_image_url || "";
  const alt = post.cover_image_alt || post.title;
  const md = (post.content || "").trim();
  let article;
  if (md) {
    const { html, h2s } = renderArticle(md, { lang: LANG, title: post.title });
    article = withContents(html, h2s, LANG);
  } else {
    article = cleanHtml(post.content_html || "", post.title);
  }
  const faq = (Array.isArray(post.faq) ? post.faq : []).filter((f) => f && f.question && f.answer);
  const updated = post.updated_at && Date.parse(post.updated_at) - Date.parse(post.published_at) > 864e5;
  const crumbs = [[T.home, "/"], [T.blog, "/blog"]];
  if (post.category) crumbs.push([post.category, categoryPath(post.category)]);
  crumbs.push([post.title, path]);

  const ld = [
    {
      "@context": "https://schema.org", "@type": "Article", headline: post.title, description, inLanguage: LANG,
      ...(cover ? { image: cover } : {}), datePublished: post.published_at, dateModified: post.updated_at || post.published_at,
      mainEntityOfPage: `${SITE}${path}`,
      ...(post.author_name ? { author: { "@type": "Person", name: post.author_name } } : { author: { "@type": "Organization", name: "OpalSwift", url: SITE } }),
      publisher: { "@type": "Organization", name: "OpalSwift", url: SITE, logo: { "@type": "ImageObject", url: `${SITE}/opalswift_gemstone_final.png` } },
    },
    crumbsLd(crumbs),
  ];
  if (faq.length) {
    ld.push({
      "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: faq.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
    });
  }
  const head = [
    `<meta property="og:type" content="article"/>`, `<meta property="og:site_name" content="OpalSwift"/>`, `<meta property="og:locale" content="he_IL"/>`,
    `<meta property="og:title" content="${esc(title)}"/>`, `<meta property="og:description" content="${esc(description)}"/>`,
    `<meta property="og:url" content="${SITE}${path}"/>`,
    ...(cover ? [`<meta property="og:image" content="${esc(cover)}"/>`, `<meta property="og:image:alt" content="${esc(alt)}"/>`, `<meta name="twitter:image" content="${esc(cover)}"/>`] : []),
    `<meta property="article:published_time" content="${esc(post.published_at)}"/>`,
    `<meta name="twitter:card" content="${cover ? "summary_large_image" : "summary"}"/>`,
    ...ld.map(jsonLd), "",
  ].join("\n");

  const coverImg = cover
    ? `<img class="cover" src="${esc(cover)}" srcset="${esc(cardUrl(cover))} 640w, ${esc(cover)} 1600w" sizes="(max-width: 768px) 100vw, 768px" alt="${esc(alt)}" width="1600" height="900" loading="eager" fetchpriority="high" decoding="async">`
    : "";
  return shell({
    title, description, path, head, bar,
    body: `<article class="art">
<p class="crumb"><a href="/blog">${T.blog}</a>${post.category ? ` › <a href="${categoryPath(post.category)}">${esc(post.category)}</a>` : ""}</p>
${coverImg}
<h1>${esc(post.title)}</h1>
<p class="byline">${post.author_name ? `${T.by} ${esc(post.author_name)} · ` : ""}<time datetime="${esc(post.published_at)}">${longDate(post.published_at)}</time>${updated ? ` · ${T.updated} <time datetime="${esc(post.updated_at)}">${longDate(post.updated_at)}</time>` : ""} · ${T.minutes(post.reading_minutes || 1)}</p>
<div class="body">
${article}
</div>
${faqBlock(faq)}
<aside class="cta"><b>${T.ctaTitle}</b> <span>${T.ctaText}</span><br><a href="${SITE_CTA.url}">${SITE_CTA.text}</a></aside>
</article>
${related.length ? `<section class="related"><h2>${T.related}</h2><div class="grid">${related.map((p, i) => card(p, i + 1)).join("\n")}</div></section>` : ""}`,
  });
}

export function notFoundPage() {
  return shell({
    title: `${T.notFound} | OpalSwift`, description: T.notFoundText, path: "/blog",
    head: `<meta name="robots" content="noindex"/>\n`,
    body: `<section class="hero"><h1>${T.notFound}</h1><p>${T.notFoundText}</p><p><a href="/blog">${T.blog}</a></p></section>`,
  });
}
