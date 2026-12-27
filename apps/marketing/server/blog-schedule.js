// Our own (file) blog articles are all built at deploy, scheduled ones too
// (scripts/build-blog.mjs). This shows each from its publish time with no
// further deploy, so an article goes live on time even when GitHub delays or
// drops a scheduled run (27 Dec 2026):
//   - a page whose time hasn't come (blog/schedule.json) answers 404;
//   - parts of a page wrapped in <!--at:TIME-->...<!--/at--> (cards, author
//     chips, sitemap lines) are left out until TIME.
import { notFoundPage } from "./blog-pages.js";

const AT = /<!--at:([^>]*?)-->([\s\S]*?)<!--\/at-->/g;

/** The page without the parts whose time hasn't come (and without the markers). */
export function hideUntil(text, now = Date.now()) {
  return text.replace(AT, (_, at, part) => (Date.parse(at) <= now ? part : ""));
}

/** { "/en/blog/<slug>": ISO time, ... } from the deploy, or {} if there is none. */
export async function schedule(env, request) {
  if (!env?.ASSETS) return {};
  try {
    const res = await env.ASSETS.fetch(new URL("/blog/schedule.json", request.url));
    if (!res.ok) return {};
    const data = await res.json();
    return data && typeof data.pages === "object" && data.pages ? data.pages : {};
  } catch {
    return {};
  }
}

/** The address as the schedule keys it: no trailing slash, no .html. */
export function pagePath(url) {
  const path = new URL(url).pathname.replace(/\.html$/, "").replace(/\/+$/, "");
  return path || "/";
}

/** True when this page has a time in the schedule and it hasn't come yet. */
export function notYet(pages, path, now = Date.now()) {
  const at = pages[path];
  return typeof at === "string" && !(Date.parse(at) <= now);
}

const ENGLISH_404 = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<meta name="robots" content="noindex"/><title>Page not found | OpalSwift</title><link rel="stylesheet" href="/blog.css"></head>
<body><main class="wrap"><section class="hero"><h1>Page not found</h1><p>This page isn't on the blog.</p><p><a href="/en/blog">Blog</a></p></section></main></body></html>
`;

export function notFoundFor(path) {
  const english = path === "/en" || path.startsWith("/en/");
  return new Response(english ? ENGLISH_404 : notFoundPage(), {
    status: 404,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60" },
  });
}

/**
 * Serves a static blog page (English blog, author pages) as of now: 404 before
 * its time, and without the cards of articles whose time hasn't come.
 */
export async function serveOnTime(context) {
  const { request, env } = context;
  if (request.method !== "GET" && request.method !== "HEAD") return context.next();
  const path = pagePath(request.url);
  if (notYet(await schedule(env, request), path)) return notFoundFor(path);
  const res = await context.next();
  if (res.status !== 200 || !(res.headers.get("content-type") || "").includes("text/html")) return res;
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  headers.delete("etag");
  // Short, so a list picks up an article soon after its time.
  headers.set("cache-control", "public, max-age=60");
  return new Response(hideUntil(await res.text()), { status: 200, headers });
}
