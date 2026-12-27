// Scheduled file articles go live on time without a deploy (27 Dec 2026: the
// osek patur article was due at 08:00 and GitHub never started the scheduled
// deploy). Every article is built ahead; the live site shows each from its time.
// This builds a real site and serves it through the Pages Functions' code,
// before and after an article's time, so ANY page that would show it early, or
// need a deploy to show it, fails here.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readPosts, duePosts, write, PUBLIC } from "../scripts/build-blog.mjs";
import { serveOnTime, hideUntil } from "../server/blog-schedule.js";
import { handleSlug, handleSitemap } from "../server/blog-routes.js";
import { filePosts } from "../server/blog-store.js";

const FIXTURES = fileURLToPath(new URL("./fixtures/blog/posts", import.meta.url));
const realNow = Date.now;
const realFetch = globalThis.fetch;
afterEach(() => { Date.now = realNow; globalThis.fetch = realFetch; });

/** A static file server like Cloudflare Pages: /x serves x.html. */
function assets(site) {
  return {
    fetch: async (url) => {
      const p = new URL(url).pathname.replace(/\/$/, "");
      for (const f of [p, `${p}.html`]) {
        const file = join(site, f);
        if (f && existsSync(file) && !file.endsWith("/")) {
          try {
            const body = readFileSync(file, "utf8");
            const type = f.endsWith(".html") ? "text/html; charset=utf-8" : f.endsWith(".json") ? "application/json" : "application/xml";
            return new Response(body, { headers: { "content-type": type } });
          } catch { /* a folder */ }
        }
      }
      return new Response("not found", { status: 404, headers: { "content-type": "text/plain" } });
    },
  };
}

const ctx = (site, path, params = {}) => {
  const env = { ASSETS: assets(site) };
  const request = new Request(`https://opalswift.com${path}`);
  return { request, env, params, next: () => env.ASSETS.fetch(request.url) };
};

test("a scheduled article shows on every page from its time, with no deploy in between", async () => {
  const site = mkdtempSync(join(tmpdir(), "site-"));
  try {
    cpSync(PUBLIC, site, { recursive: true });
    // The deploy ran before either article's time, and never again.
    write(duePosts(readPosts(FIXTURES)), site);
    globalThis.fetch = async () => new Response("[]", { headers: { "content-range": "*/0" } }); // no app posts
    const early = "simple-photography-quote"; // 24 Dec 18:00 Israel time, by Ruth
    const status = async (path) => (await serveOnTime(ctx(site, path))).status;
    const body = async (path) => (await serveOnTime(ctx(site, path))).text();

    for (const [now, shown] of [[Date.parse("2026-12-24T12:00:00+02:00"), false], [Date.parse("2026-12-24T18:00:00+02:00"), true]]) {
      Date.now = () => now;
      const say = shown ? "after its time" : "before its time";
      assert.equal(await status(`/en/blog/${early}`), shown ? 200 : 404, `English article ${say}`);
      assert.equal(await status("/en/blog/authors/ruth"), shown ? 200 : 404, `its author's page ${say}`);
      assert.equal(await status("/blog/authors/ruth"), shown ? 200 : 404, `its Hebrew author's page ${say}`);
      assert.equal((await body("/en/blog")).includes(`/en/blog/${early}"`), shown, `English blog list ${say}`);
      assert.equal((await body("/en/blog")).includes("/en/blog/authors/ruth"), shown, `author chip ${say}`);
      assert.equal((await handleSlug(ctx(site, `/blog/${early}`, { slug: early }))).status, shown ? 200 : 404, `Hebrew article ${say}`);
      const map = await (await handleSitemap(ctx(site, "/sitemap.xml"))).text();
      assert.equal(map.includes(`/en/blog/${early}<`), shown, `sitemap ${say}`);
      const listed = (await filePosts({ ASSETS: assets(site) }, new Request("https://opalswift.com/blog"))).map((p) => p.slug);
      assert.equal(listed.includes(early), shown, `Hebrew blog list and RSS ${say}`);
      // The earlier article is live all along; no page shows a marker.
      assert.equal(await status("/en/blog/reminder-letters-trial"), 200);
      assert.ok(!(await body("/en/blog")).includes("<!--at:"));
    }
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

test("hideUntil keeps a part from its time and drops it before", () => {
  const t = "2026-12-27T06:00:00.000Z";
  const page = `a<!--at:${t}-->B<!--/at-->c<!--at:not-a-date-->D<!--/at-->`;
  assert.equal(hideUntil(page, Date.parse(t) - 1), "ac", "before its time, and a broken time stays hidden");
  assert.equal(hideUntil(page, Date.parse(t)), "aBc");
});
