// Reads the Hebrew blog's posts for the website's Pages Functions.
//
// Two sources, one blog:
//   - posts the blog-writing app sent (Supabase table blog_posts, read live
//     with the public publishable key; the table only lets the public read
//     published posts whose time has passed);
//   - OpalSwift's own articles (files in apps/marketing/blog/posts), listed
//     in /blog/file-posts.json by the deploy, light fields only.
// A file article always wins its address.
//
// Light loading (the blog may grow to thousands of posts): lists read only
// LIST_FIELDS, every filter and limit goes into the query, every list is
// ordered newest first then by id, and nothing reads all posts to use a few.

export const SUPABASE_URL = "https://oogxajjanbyqhljxcmql.supabase.co";
// The live project's publishable key: public by design (it is in the app's
// pages and in deploy-prod.yml). Row Level Security decides what it can read.
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_-bZQ2R-dGyWCeeN1hJo_dA_CGHhbOR9";
export const INDEX_PAGE_SIZE = 12;
export const LIST_FIELDS = "id,slug,title,excerpt,category,cover_image_url,cover_image_alt,published_at,updated_at";
export const POST_FIELDS = `${LIST_FIELDS},content,content_html,faq,meta_title,meta_description,author_name,reading_minutes,tags`;
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SITEMAP_PAGE = 1000;

export class StoreError extends Error {}

function cfg(env) {
  return {
    url: (env?.BLOG_SUPABASE_URL || SUPABASE_URL).replace(/\/$/, ""),
    key: env?.BLOG_SUPABASE_KEY || SUPABASE_PUBLISHABLE_KEY,
  };
}

/** One PostgREST read. Returns { rows, total } (total only when asked). */
export async function rest(env, path, { count = false } = {}) {
  const { url, key } = cfg(env);
  const res = await fetch(`${url}/rest/v1/${path}`, {
    headers: { apikey: key, accept: "application/json", ...(count ? { prefer: "count=exact" } : {}) },
  });
  if (res.status === 416) return { rows: [], total: count ? totalFrom(res) : null }; // offset past the end
  if (!res.ok) throw new StoreError(`blog store answered ${res.status}`);
  const rows = await res.json();
  return { rows, total: count ? totalFrom(res) : null };
}

function totalFrom(res) {
  const m = /\/(\d+)$/.exec(res.headers.get("content-range") || "");
  return m ? Number(m[1]) : 0;
}

const nowIso = () => new Date().toISOString();
const live = () => `status=eq.published&published_at=lte.${encodeURIComponent(nowIso())}`;
const ORDER = "order=published_at.desc,id.desc";
const enc = encodeURIComponent;

/** Our own articles, from the deploy's light list (newest first). */
export async function filePosts(env, request) {
  if (!env?.ASSETS) return [];
  try {
    const res = await env.ASSETS.fetch(new URL("/blog/file-posts.json", request.url));
    if (!res.ok) return [];
    const data = await res.json();
    const now = Date.now();
    return (Array.isArray(data?.posts) ? data.posts : [])
      .filter((p) => SLUG_RE.test(p.slug) && Date.parse(p.published_at) <= now)
      .map((p) => ({ ...p, id: `file:${p.slug}`, file: true }));
  } catch {
    return [];
  }
}

/** Newest first; at the same time, app posts before file posts, then by id. */
export function newerFirst(a, b) {
  const t = Date.parse(b.published_at) - Date.parse(a.published_at);
  if (t) return t;
  if (!!a.file !== !!b.file) return a.file ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/**
 * One page of the index (all posts) or of a category (app posts only).
 * Returns { posts, total, pageCount }. Reads at most
 * INDEX_PAGE_SIZE + (number of file articles) light rows.
 */
export async function listPage(env, request, { page = 1, category = null } = {}) {
  const size = INDEX_PAGE_SIZE;
  const off = (page - 1) * size;
  const files = category ? [] : (await filePosts(env, request)).sort(newerFirst);
  const m = files.length;
  const cat = category ? `&category=eq.${enc(category)}` : "";

  const from = Math.max(0, off - m);
  const limit = off + size - from;
  const { rows, total: dbTotal } = await rest(env,
    `blog_posts?select=${LIST_FIELDS}&${live()}${cat}&${ORDER}&offset=${from}&limit=${limit}`, { count: true });
  const total = (dbTotal ?? 0) + m;

  let start = from;
  let merged;
  if (rows.length) {
    // App rows before `from` weren't read. Files newer than rows[0] then sit
    // somewhere among them, so their places are unknown, but they all come
    // before this page. From the very start, every place is known.
    const before = files.filter((f) => newerFirst(f, rows[0]) < 0);
    start = from === 0 ? 0 : from + before.length;
    merged = [...rows, ...(from === 0 ? files : files.filter((f) => !before.includes(f)))].sort(newerFirst);
  } else {
    // No app rows in reach: either there are no app posts (files only), or
    // the page is past the end (empty).
    return pageOf(filesOnly(files, dbTotal ?? 0, off, size), total, size);
  }
  return pageOf(merged.slice(off - start, off - start + size), total, size);
}

function filesOnly(files, dbTotal, off, size) {
  // Only reached when the window has no app rows: either there are no app
  // posts at all, or the page is past them (then off >= total and it's empty).
  return dbTotal === 0 ? files.slice(off, off + size) : [];
}

function pageOf(posts, total, size) {
  return { posts, total, pageCount: Math.max(1, Math.ceil(total / size)) };
}

/** The category names in use (only that field, deduplicated, paged through). */
export async function categories(env) {
  const out = new Set();
  for (let from = 0; ; from += SITEMAP_PAGE) {
    const { rows } = await rest(env,
      `blog_posts?select=category&${live()}&category=not.is.null&order=category.asc,id.asc&offset=${from}&limit=${SITEMAP_PAGE}`);
    for (const r of rows) if (r.category) out.add(r.category);
    if (rows.length < SITEMAP_PAGE) break;
  }
  return [...out].sort((a, b) => a.localeCompare(b, "he"));
}

/** One full post by slug, or null. */
export async function postBySlug(env, slug) {
  if (!SLUG_RE.test(slug)) return null;
  const { rows } = await rest(env, `blog_posts?select=${POST_FIELDS}&${live()}&slug=eq.${enc(slug)}&limit=1`);
  return rows[0] ?? null;
}

/** Up to 3 related posts: same category first, then the newest others. */
export async function relatedPosts(env, post, want = 3) {
  const not = `id=neq.${enc(post.id)}`;
  let found = [];
  if (post.category) {
    ({ rows: found } = await rest(env,
      `blog_posts?select=${LIST_FIELDS}&${live()}&category=eq.${enc(post.category)}&${not}&${ORDER}&limit=${want}`));
  }
  if (found.length < want) {
    const skip = [post.id, ...found.map((r) => r.id)].map(enc).join(",");
    const { rows } = await rest(env,
      `blog_posts?select=${LIST_FIELDS}&${live()}&id=not.in.(${skip})&${ORDER}&limit=${want - found.length}`);
    found = [...found, ...rows];
  }
  return found;
}

/** Every live app post's address fields, paged through (the sitemap). */
export async function allSlugs(env) {
  const out = [];
  for (let from = 0; ; from += SITEMAP_PAGE) {
    const { rows } = await rest(env,
      `blog_posts?select=slug,published_at,updated_at&${live()}&${ORDER}&offset=${from}&limit=${SITEMAP_PAGE}`);
    out.push(...rows);
    if (rows.length < SITEMAP_PAGE) break;
  }
  return out;
}

/** The newest posts for RSS (light fields), app and file articles together. */
export async function newest(env, request, n = 100) {
  const { rows } = await rest(env,
    `blog_posts?select=slug,title,excerpt,category,published_at,updated_at,id&${live()}&${ORDER}&limit=${n}`);
  const files = await filePosts(env, request);
  return [...rows, ...files].sort(newerFirst).slice(0, n);
}

/** The site setting for a key and language, or null. Read once per page. */
export async function setting(env, key, lang) {
  try {
    const { rows } = await rest(env, `site_settings?select=value&key=eq.${enc(key)}&lang=eq.${enc(lang)}&limit=1`);
    return rows[0]?.value ?? null;
  } catch {
    return null;
  }
}
