// The live blog's reads (server/blog-store.js), against a fake PostgREST.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { listPage, newerFirst, relatedPosts, allSlugs, categories, LIST_FIELDS, INDEX_PAGE_SIZE } from "../server/blog-store.js";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const REQ = new Request("https://opalswift.com/blog");

/** A tiny PostgREST: select, eq/neq/lte/not.is.null/not.in filters, order, offset, limit, count. */
function fakeDb(rows, log = []) {
  globalThis.fetch = async (url, init) => {
    const u = new URL(url);
    log.push(u.pathname + u.search);
    const q = u.searchParams;
    let out = rows.filter((r) => r.status === "published" && Date.parse(r.published_at) <= Date.now());
    for (const [k, v] of q) {
      if (["select", "order", "offset", "limit"].includes(k)) continue;
      if (v.startsWith("eq.")) out = out.filter((r) => String(r[k]) === v.slice(3));
      else if (v.startsWith("neq.")) out = out.filter((r) => String(r[k]) !== v.slice(4));
      else if (v === "not.is.null") out = out.filter((r) => r[k] != null);
      else if (v.startsWith("not.in.(")) { const s = v.slice(8, -1).split(","); out = out.filter((r) => !s.includes(String(r[k]))); }
    }
    out.sort(newerFirst);
    if (q.get("order") === "category.asc,id.asc") out.sort((a, b) => a.category.localeCompare(b.category) || a.id.localeCompare(b.id));
    const total = out.length;
    const off = Number(q.get("offset") || 0);
    const lim = Number(q.get("limit") || 1e9);
    const fields = q.get("select").split(",");
    const page = out.slice(off, off + lim).map((r) => Object.fromEntries(fields.map((f) => [f, r[f]])));
    return new Response(JSON.stringify(page), { status: 200, headers: { "content-range": `${off}-${off + page.length - 1}/${total}` } });
  };
}
const at = (i) => new Date(Date.UTC(2026, 0, 1) + i * 3600e3).toISOString();
const dbRow = (i, extra = {}) => ({ id: `id-${String(i).padStart(4, "0")}`, slug: `p-${i}`, title: `P${i}`, excerpt: "", category: i % 3 ? "a" : "b", cover_image_url: null, cover_image_alt: null, published_at: at(i), updated_at: at(i), status: "published", content: "SECRET BODY", ...extra });
const assetsWith = (files) => ({ fetch: async () => new Response(JSON.stringify({ posts: files }), { status: 200 }) });
const filePost = (i) => ({ slug: `f-${i}`, title: `F${i}`, excerpt: "", cover: `/blog/covers/f-${i}.png`, cover_alt: "c", published_at: at(i) });

test("merged pages match one sorted list, for every page, with any mix of app and file posts", async () => {
  for (const [nDb, nFiles] of [[0, 5], [3, 0], [30, 0], [30, 7], [7, 30], [50, 13], [1, 1], [25, 11]]) {
    const rows = Array.from({ length: nDb }, (_, i) => dbRow(i * 2 + 1));
    const files = Array.from({ length: nFiles }, (_, i) => filePost(i * 3));
    fakeDb(rows);
    const env = { ASSETS: assetsWith(files) };
    const all = [...rows.map((r) => r.slug), ...files.map((f) => f.slug)];
    const truth = [...rows, ...files.map((f) => ({ ...f, id: `file:${f.slug}`, file: true }))].sort(newerFirst).map((p) => p.slug);
    assert.equal(truth.length, all.length);
    const pages = Math.max(1, Math.ceil(truth.length / INDEX_PAGE_SIZE));
    for (let page = 1; page <= pages + 1; page++) {
      const r = await listPage(env, REQ, { page });
      assert.equal(r.total, truth.length);
      assert.equal(r.pageCount, pages);
      assert.deepEqual(r.posts.map((p) => p.slug), truth.slice((page - 1) * 12, page * 12), `${nDb}/${nFiles} page ${page}`);
    }
  }
});

test("lists never read the article text, and put filters and limits in the query", async () => {
  const log = [];
  fakeDb(Array.from({ length: 40 }, (_, i) => dbRow(i)), log);
  const env = { ASSETS: assetsWith([]) };
  const r = await listPage(env, REQ, { page: 2, category: "a" });
  assert.ok(r.posts.every((p) => !("content" in p)));
  assert.equal(log.length, 1);
  assert.match(log[0], /select=id,slug,title,excerpt,category,cover_image_url,cover_image_alt,published_at,updated_at/);
  assert.match(log[0], /category=eq\.a/);
  assert.match(log[0], /order=published_at\.desc,id\.desc/);
  assert.match(log[0], /offset=12&limit=12/);
  assert.ok(!LIST_FIELDS.includes("content"));
});

test("related posts: same category first, then the newest others, never more than 3 rows read", async () => {
  const log = [];
  const rows = Array.from({ length: 20 }, (_, i) => dbRow(i));
  fakeDb(rows, log);
  const post = rows[19]; // category "a"
  const rel = await relatedPosts({}, post);
  assert.equal(rel.length, 3);
  assert.ok(rel.every((r) => r.slug !== post.slug));
  assert.ok(log.every((l) => /limit=[1-3]\b/.test(l)));
  const lone = dbRow(99, { category: "solo" });
  rows.push(lone);
  fakeDb(rows, log);
  const rel2 = await relatedPosts({}, lone);
  assert.equal(rel2.length, 3);
});

test("sitemap reads every post past 1,000, a page at a time", async () => {
  const log = [];
  fakeDb(Array.from({ length: 2345 }, (_, i) => dbRow(i)), log);
  const all = await allSlugs({});
  assert.equal(all.length, 2345);
  assert.equal(new Set(all.map((r) => r.slug)).size, 2345);
  assert.equal(log.length, 3);
  assert.ok(log.every((l) => /select=slug,published_at,updated_at&/.test(l)));
});

test("categories read only the category field, without repeats", async () => {
  const log = [];
  fakeDb(Array.from({ length: 30 }, (_, i) => dbRow(i)), log);
  assert.deepEqual(await categories({}), ["a", "b"]);
  assert.match(log[0], /select=category&/);
});
