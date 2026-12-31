// Request handling for the live Hebrew blog (/blog, /blog/<slug>,
// /blog/category/<name>, /blog/rss.xml, /sitemap.xml, /api/bar-click).
// The files in functions/ only point here, so this can be tested in node.
import {
  listPage, categories, postBySlug, relatedPosts, allSlugs, newest, setting, SLUG_RE, StoreError, filePosts,
  SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY,
} from "./blog-store.js";
import {
  indexPage, categoryPage, postPage, notFoundPage, stickyBar, SITE, T, blogPath, categoryPath, pageHref,
} from "./blog-pages.js";
import { esc } from "./blog-markdown.js";
import { schedule, notYet, hideUntil } from "./blog-schedule.js";

// Only our own script runs on blog pages; a post's HTML can never run code.
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' https: data:",
  "frame-src https://www.youtube-nocookie.com https://www.youtube.com",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": CSP,
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "cache-control": "public, max-age=60",
};
const html = (body, status = 200) => new Response(body, { status, headers: HTML_HEADERS });
const notFound = () => html(notFoundPage(), 404);
const FEED_CACHE = "public, max-age=900, s-maxage=900";

/**
 * ?page: absent → 1; "1" → redirect to the clean address; 2, 3, … → that
 * page; anything else (abc, 0, -1, 1.5, 02) → null (404).
 */
export function readPage(url) {
  const values = url.searchParams.getAll("page");
  if (!values.length) return { page: 1 };
  if (values.length > 1) return null;
  const v = values[0];
  if (v === "1") return { redirect: true };
  if (!/^[1-9][0-9]{0,5}$/.test(v)) return null;
  return { page: Number(v) };
}

async function barHtml(env) {
  return stickyBar(await setting(env, "sticky_bar", "he"));
}

async function listResponse(env, request, { category }) {
  const url = new URL(request.url);
  const basePath = category ? categoryPath(category) : "/blog";
  const p = readPage(url);
  if (!p) return notFound();
  if (p.redirect) return Response.redirect(`${url.origin}${basePath}`, 301);
  let result;
  try {
    result = await listPage(env, request, { page: p.page, category });
  } catch (e) {
    if (p.page > 1) return notFound(); // an offset the store can't serve
    throw e;
  }
  if (p.page > result.pageCount || (category && result.total === 0)) return notFound();
  const [cats, bar] = await Promise.all([categories(env).catch(() => []), barHtml(env)]);
  const args = { posts: result.posts, page: p.page, pageCount: result.pageCount, cats, bar };
  return html(category ? categoryPage({ category, ...args }) : indexPage(args));
}

export async function handleIndex({ request, env }) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  return await listResponse(env, request, { category: null });
}

export async function handleCategory({ request, env, params }) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  let category = "";
  try { category = decodeURIComponent(String(params.category ?? "")); } catch { return notFound(); }
  category = category.trim();
  if (!category || category.length > 80) return notFound();
  return await listResponse(env, request, { category });
}

/** Adds the bottom bar and the blog script to one of our own (file) article pages. */
export function withBar(page, bar) {
  let out = page;
  if (!out.includes('name="zippy-bar"')) out = out.replace("</head>", '<meta name="zippy-bar" content="db">\n<script src="/blog.js" defer></script>\n</head>');
  if (bar) out = out.replace("</body>", `${bar}\n</body>`);
  return out;
}

export async function handleSlug(context) {
  const { request, env, params } = context;
  const slug = String(params.slug ?? "");
  if (slug === "rss.xml") return await handleRss(context);
  if (!SLUG_RE.test(slug)) return context.next();
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });

  // One of our own articles wins its address, from its time (built ahead of it).
  if (notYet(await schedule(env, request), `/blog/${slug}`)) return notFound();
  const own = await context.next();
  if (own.status === 200 && (own.headers.get("content-type") || "").includes("text/html")) {
    const headers = new Headers(own.headers);
    headers.set("content-security-policy", CSP);
    headers.set("cache-control", "public, max-age=60");
    headers.delete("content-length");
    return new Response(withBar(await own.text(), await barHtml(env)), { status: 200, headers });
  }

  const post = await postBySlug(env, slug);
  if (!post) return notFound();
  const [related, bar] = await Promise.all([relatedPosts(env, post).catch(() => []), barHtml(env)]);
  return html(postPage({ post, related, bar }));
}

const xmlEsc = (s) => esc(s);

export async function handleRss({ request, env }) {
  const posts = await newest(env, request, 100);
  const items = posts.map((p) => `<item><title>${xmlEsc(p.title)}</title><link>${SITE}${blogPath(p.slug)}</link><guid isPermaLink="true">${SITE}${blogPath(p.slug)}</guid><pubDate>${new Date(p.published_at).toUTCString()}</pubDate>${p.category ? `<category>${xmlEsc(p.category)}</category>` : ""}<description>${xmlEsc(p.excerpt || "")}</description></item>`).join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>${xmlEsc(T.title)}</title><link>${SITE}/blog</link><description>${xmlEsc(T.intro)}</description><language>he</language>
<atom:link href="${SITE}/blog/rss.xml" rel="self" type="application/rss+xml"/>
${items}
</channel></rss>
`;
  return new Response(body, { headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": FEED_CACHE } });
}

/** The site's static sitemap plus every live app post (never ?page= addresses). */
export async function handleSitemap(context) {
  const { env } = context;
  const base = await context.next();
  let xml = base.ok ? hideUntil(await base.text()) : `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n`;
  const own = new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
  let lines = [];
  try {
    const rows = await allSlugs(env);
    lines = rows.map((r) => ({ url: `${SITE}${blogPath(r.slug)}`, day: (r.updated_at || r.published_at || "").slice(0, 10) }))
      .filter(({ url }) => !own.has(url))
      .map(({ url, day }) => `  <url><loc>${url}</loc>${day ? `<lastmod>${day}</lastmod>` : ""}</url>`);
  } catch {
    // The store is down: still serve the site's own sitemap.
  }
  if (!own.has(`${SITE}/blog`)) lines.unshift(`  <url><loc>${SITE}/blog</loc></url>`);
  xml = xml.replace("</urlset>", `${lines.join("\n")}${lines.length ? "\n" : ""}</urlset>`);
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": FEED_CACHE } });
}

/** One click on the bottom bar's button: add 1, store nothing about the visitor. */
export async function handleBarClick({ request, env }) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  let page = "";
  try {
    const body = await request.json();
    page = typeof body?.page === "string" ? body.page : "";
  } catch {
    // count under the empty page
  }
  const url = (env?.BLOG_SUPABASE_URL || SUPABASE_URL).replace(/\/$/, "");
  const key = env?.BLOG_SUPABASE_KEY || SUPABASE_PUBLISHABLE_KEY;
  try {
    await fetch(`${url}/rest/v1/rpc/count_sticky_bar_click`, {
      method: "POST",
      headers: { apikey: key, "content-type": "application/json" },
      body: JSON.stringify({ p_lang: "he", p_page: page.slice(0, 400) }),
    });
  } catch {
    // a lost click is fine
  }
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

export { StoreError, filePosts, pageHref };
