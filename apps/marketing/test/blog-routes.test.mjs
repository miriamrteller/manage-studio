// The live Hebrew blog's pages (server/blog-routes.js + blog-pages.js), with a fake store.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleIndex, handleSlug, handleCategory, handleSitemap, handleBarClick, readPage, CSP, withBar } from "../server/blog-routes.js";
import { SITE_CTA, pageNumbers, stickyBar, cardUrl } from "../server/blog-pages.js";

const realFetch = globalThis.fetch;
let rows, settings, log;
const at = (i) => new Date(Date.UTC(2026, 0, 1) + i * 3600e3).toISOString();
const row = (i, extra = {}) => ({
  id: `id-${String(i).padStart(4, "0")}`, slug: `post-${i}`, title: `כותרת ${i}`, excerpt: "תקציר", category: i % 2 ? "כספים" : "שיווק",
  cover_image_url: `https://x.supabase.co/storage/v1/object/public/blog-covers/post-${i}.webp?v=1`, cover_image_alt: i === 3 ? "" : `תמונה ${i}`,
  published_at: at(i), updated_at: at(i), status: "published", content: `## א\n\nטקסט ${i}\n\n## ב\n\n## ג\n\n## ד\n\n## מקורות\n`, content_html: "<script>x()</script>",
  faq: [{ question: "ש?", answer: "ת." }], meta_title: null, meta_description: null, author_name: null, reading_minutes: 2, tags: [], ...extra,
});

beforeEach(() => {
  rows = Array.from({ length: 30 }, (_, i) => row(i + 1));
  settings = { "sticky_bar|he": { enabled: true, text: "הפתרון: OpalSwift", url: "https://opalswift.com", version: 1 } };
  log = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    log.push(u.pathname + u.search);
    const q = u.searchParams;
    if (u.pathname.endsWith("/rpc/count_sticky_bar_click")) return new Response(null, { status: 204 });
    if (u.pathname.endsWith("/site_settings")) {
      const v = settings[`${q.get("key").slice(3)}|${q.get("lang").slice(3)}`];
      return new Response(JSON.stringify(v ? [{ value: v }] : []));
    }
    let out = rows.filter((r) => r.status === "published");
    for (const [k, v] of q) {
      if (["select", "order", "offset", "limit", "status", "published_at"].includes(k)) continue;
      if (v.startsWith("eq.")) out = out.filter((r) => String(r[k]) === v.slice(3));
      else if (v.startsWith("neq.")) out = out.filter((r) => String(r[k]) !== v.slice(4));
      else if (v === "not.is.null") out = out.filter((r) => r[k] != null);
      else if (v.startsWith("not.in.(")) { const s = v.slice(8, -1).split(","); out = out.filter((r) => !s.includes(String(r[k]))); }
    }
    out.sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at) || (a.id < b.id ? 1 : -1));
    const total = out.length;
    const off = Number(q.get("offset") || 0);
    const page = out.slice(off, off + Number(q.get("limit") || 1e9));
    const f = q.get("select").split(",");
    return new Response(JSON.stringify(page.map((r) => Object.fromEntries(f.map((k) => [k, r[k]])))), { headers: { "content-range": `0-0/${total}` } });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const files = [{ slug: "why-i-built-opalswift", title: "למה בניתי", excerpt: "", cover: "/blog/covers/why-i-built-opalswift.png", cover_alt: "כיסוי", published_at: at(5.5) }];
const ASSETS = {
  fetch: async (u) => {
    const p = new URL(u).pathname;
    if (p === "/blog/file-posts.json") return new Response(JSON.stringify({ posts: files }));
    return new Response("nf", { status: 404 });
  },
};
const ctx = (path, extra = {}) => ({
  request: new Request(`https://opalswift.com${path}`), env: { ASSETS }, params: {},
  next: async () => new Response("nf", { status: 404 }), ...extra,
});
const text = async (res) => ({ res, body: await res.text() });

test("?page: 1 redirects, bad values are 404, good ones are pages", () => {
  const r = (q) => readPage(new URL(`https://x/blog${q}`));
  assert.deepEqual(r(""), { page: 1 });
  assert.deepEqual(r("?page=1"), { redirect: true });
  assert.deepEqual(r("?page=2"), { page: 2 });
  for (const bad of ["?page=abc", "?page=0", "?page=-1", "?page=1.5", "?page=02", "?page=", "?page=2&page=3"]) assert.equal(r(bad), null, bad);
});

test("/blog: 12 cards, real page links to #posts, one id=posts, self canonical, CSP", async () => {
  const { res, body } = await text(await handleIndex(ctx("/blog")));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-security-policy"), CSP);
  assert.equal((body.match(/class="card/g) || []).length, 12);
  assert.equal((body.match(/id="posts"/g) || []).length, 1);
  assert.match(body, /href="\/blog\?page=2#posts"/);
  assert.match(body, /href="\/blog\?page=3#posts"/); // last page (31 posts)
  assert.match(body, /<link rel="canonical" href="https:\/\/opalswift.com\/blog"\/>/);
  assert.match(body, /<meta name="zippy-bar" content="db">/);
  assert.equal((body.match(/fetchpriority="high"/g) || []).length, 1);
  assert.ok(!/href="\/blog\?page=1/.test(body));
  assert.ok(!/<link rel="canonical"[^>]*#/.test(body));
  // Only light fields were read for the list.
  assert.ok(log.filter((l) => l.includes("blog_posts?select=id,slug")).every((l) => !/content|faq/.test(l)));
});

test("/blog?page=2: posts 13-24, only 2 is current, title says page 2, prev/next links", async () => {
  const { res, body } = await text(await handleIndex(ctx("/blog?page=2")));
  assert.equal(res.status, 200);
  assert.equal((body.match(/aria-current="page"/g) || []).length, 2); // the page number and the "All" chip
  assert.match(body, /<span class="pg cur" aria-current="page">2<\/span>/);
  assert.ok(!/<a class="pg"[^>]*aria-current/.test(body));
  assert.match(body, /<title>[^<]*— עמוד 2<\/title>/);
  assert.match(body, /<link rel="canonical" href="https:\/\/opalswift.com\/blog\?page=2"\/>/);
  assert.match(body, /<link rel="prev" href="https:\/\/opalswift.com\/blog"\/>/);
  assert.match(body, /<link rel="next" href="https:\/\/opalswift.com\/blog\?page=3"\/>/);
  assert.match(body, /href="\/blog#posts"/);
});

test("?page=1 → 301 to /blog; abc, 0 and past the last page → 404", async () => {
  const r1 = await handleIndex(ctx("/blog?page=1"));
  assert.equal(r1.status, 301);
  assert.equal(r1.headers.get("location"), "https://opalswift.com/blog");
  for (const q of ["abc", "0", "4", "99"]) assert.equal((await handleIndex(ctx(`/blog?page=${q}`))).status, 404, q);
});

test("category chips are real links, encoded once; category pages read only that category", async () => {
  const { body } = await text(await handleIndex(ctx("/blog")));
  assert.match(body, /href="\/blog\/category\/%D7%9B%D7%A1%D7%A4%D7%99%D7%9D"/);
  assert.ok(!body.includes("%25"));
  const res = await handleCategory(ctx("/blog/category/%D7%9B%D7%A1%D7%A4%D7%99%D7%9D", { params: { category: "%D7%9B%D7%A1%D7%A4%D7%99%D7%9D" } }));
  const page = await res.text();
  assert.equal(res.status, 200);
  assert.equal((page.match(/class="card/g) || []).length, 12);
  assert.match(page, /id="posts"/);
  assert.equal((await handleCategory(ctx("/blog/category/x", { params: { category: "nothing" } }))).status, 404);
});

test("a post page: cover first and eager, title is the only H1, contents box, FAQ, CTA, related, no scripts from the post", async () => {
  const res = await handleSlug(ctx("/blog/post-3", { params: { slug: "post-3" } }));
  const body = await res.text();
  assert.equal(res.status, 200);
  assert.equal((body.match(/<h1/g) || []).length, 1);
  assert.match(body, /fetchpriority="high"/);
  assert.equal((body.match(/fetchpriority="high"/g) || []).length, 1);
  assert.match(body, /srcset="[^"]*post-3-card\.webp\?v=1 640w, [^"]*post-3\.webp\?v=1 1600w"/);
  assert.match(body, /alt="כותרת 3"/); // empty cover alt falls back to the title
  assert.match(body, /<nav class="toc"/);
  assert.ok(!/href="#מקורות"/.test(body));
  assert.match(body, /"@type":"FAQPage"/);
  assert.match(body, /"@type":"BreadcrumbList"/);
  assert.match(body, /<details><summary>ש\?<\/summary>/);
  assert.ok(body.includes(SITE_CTA.text));
  assert.match(body, /<section class="related">/);
  assert.ok(!body.includes("x()"));
  const imgs = [...body.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  for (const img of imgs) assert.match(img, /alt="[^"]+"|class="sbar-logo"|width="28"/, img);
  for (const img of imgs.filter((i) => !/fetchpriority|sbar-logo|width="28"/.test(i))) assert.match(img, /loading="lazy"/, img);
  // Queries: the post, related (up to 2), the setting. Never a list of every post.
  assert.ok(log.length <= 4, log.join("\n"));
  assert.ok(log.every((l) => /limit=\d/.test(l)));
});

test("unknown or draft posts are 404; scheduled posts are not shown (the store filters by time)", async () => {
  assert.equal((await handleSlug(ctx("/blog/nope", { params: { slug: "nope" } }))).status, 404);
  const q = log.find((l) => l.includes("slug=eq.nope"));
  assert.match(q, /status=eq\.published&published_at=lte\./);
});

test("our own article wins its address and gets the bar and the meta tag", async () => {
  const page = "<html><head><title>x</title></head><body><p>ours</p></body></html>";
  const res = await handleSlug(ctx("/blog/why-i-built-opalswift", {
    params: { slug: "why-i-built-opalswift" },
    next: async () => new Response(page, { status: 200, headers: { "content-type": "text/html" } }),
  }));
  const body = await res.text();
  assert.match(body, /<p>ours<\/p>/);
  assert.match(body, /<meta name="zippy-bar" content="db">/);
  assert.match(body, /class="sbar"/);
  assert.ok(!log.some((l) => l.includes("slug=eq.why-i-built-opalswift")));
});

test("the bar: only when on, with words and an http(s) link", () => {
  assert.equal(stickyBar(null), "");
  assert.equal(stickyBar({ enabled: false, text: "a", url: "https://x" }), "");
  assert.equal(stickyBar({ enabled: true, text: " ", url: "https://x" }), "");
  assert.equal(stickyBar({ enabled: true, text: "a", url: "javascript:alert(1)" }), "");
  assert.match(stickyBar({ enabled: true, text: "a", url: "https://x" }), /<a class="btn btn-primary sbar-btn" href="https:\/\/x">a<\/a>/);
  assert.equal(withBar("<head></head><body></body>", ""), '<head><meta name="zippy-bar" content="db">\n<script src="/blog.js" defer></script>\n</head><body></body>');
});

test("bar clicks go to the one narrow function, with the page only", async () => {
  const res = await handleBarClick({ request: new Request("https://opalswift.com/api/bar-click", { method: "POST", body: JSON.stringify({ page: "/blog/post-3", version: 99 }) }), env: {} });
  assert.equal(res.status, 204);
  assert.ok(log.some((l) => l === "/rest/v1/rpc/count_sticky_bar_click"));
});

test("sitemap: the static one plus every app post, no ?page=, cached 15 minutes", async () => {
  const res = await handleSitemap(ctx("/sitemap.xml", {
    next: async () => new Response('<?xml version="1.0"?>\n<urlset>\n  <url><loc>https://opalswift.com/</loc></url>\n</urlset>\n'),
  }));
  const xml = await res.text();
  assert.equal(res.headers.get("cache-control"), "public, max-age=900, s-maxage=900");
  assert.equal((xml.match(/\/blog\/post-/g) || []).length, 30);
  assert.ok(!xml.includes("?page="));
});

test("sitemap: each app post keeps its own date when one of our own articles has the same address", async () => {
  const kept = rows;
  rows = [1, 2, 3].map((i) => ({ ...row(i), updated_at: `2026-11-0${i}T10:00:00Z` }));
  const xml = await (await handleSitemap(ctx("/sitemap.xml", {
    next: async () => new Response("<urlset>\n  <url><loc>https://opalswift.com/blog/post-1</loc></url>\n</urlset>\n"),
  }))).text();
  rows = kept;
  assert.match(xml, /\/blog\/post-2<\/loc><lastmod>2026-11-02</);
  assert.match(xml, /\/blog\/post-3<\/loc><lastmod>2026-11-03</);
});

test("RSS: at most 100 items, Hebrew, cached", async () => {
  rows = Array.from({ length: 140 }, (_, i) => row(i + 1));
  const res = await handleSlug(ctx("/blog/rss.xml", { params: { slug: "rss.xml" } }));
  const xml = await res.text();
  assert.equal((xml.match(/<item>/g) || []).length, 100);
  assert.match(xml, /<language>he<\/language>/);
  assert.equal(res.headers.get("cache-control"), "public, max-age=900, s-maxage=900");
});

test("pages far back stay a few clicks away", () => {
  assert.deepEqual(pageNumbers(1, 3), [1, 2, 3]);
  assert.deepEqual(pageNumbers(1, 40), [1, 2, 5, 10, 15, 20, 25, 30, 35, 40]);
});

test("card copy: -card before the extension, query kept", () => {
  assert.equal(cardUrl("https://x/a/b-c.webp?v=2"), "https://x/a/b-c-card.webp?v=2");
});

test("the blog's call to action is the home page's main button, word for word", () => {
  const home = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const m = /<div class="nav-cta">[\s\S]*?<a href="([^"]+)" class="btn btn-primary"[^>]*data-he="([^"]+)"/.exec(home);
  assert.ok(m, "home page header button not found");
  assert.equal(SITE_CTA.text, m[2]);
  assert.ok(SITE_CTA.url.endsWith(m[1]));
});

test("_routes.json: functions run only for the API, the blog and the sitemap", () => {
  const r = JSON.parse(readFileSync(new URL("../public/_routes.json", import.meta.url), "utf8"));
  assert.deepEqual(r.include, ["/api/*", "/blog", "/blog/*", "/en/blog", "/en/blog/*", "/sitemap.xml"]);
  assert.ok(r.exclude.includes("/blog/covers/*"));
});

test("live blog pages host their own fonts: no Google Fonts link", async () => {
  const body = await (await handleIndex(ctx("/blog"))).text();
  assert.ok(!body.includes("fonts.googleapis.com"));
  assert.equal((body.match(/rel="preload"[^>]*as="font"/g) || []).length, 2);
  assert.ok(!/rel="preload"[^>]*as="image"/.test(body));
});
