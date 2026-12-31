// Every address opalswift.com gives Google answers 200 as it is (no redirect,
// no 404), and every page's canonical is its own address. Added after Search
// Console reported "Page with redirect" on 24 Dec 2026 (blog front pages built
// as blog/index.html, internal links to page.html). Checks the whole kind:
// links, canonical, hreflang, og:url, JSON-LD and the sitemap, on the site as
// the deploy builds it, blog included.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readPosts, duePosts, write, PUBLIC } from "../scripts/build-blog.mjs";
import { route, addressProblems } from "../scripts/pages-routes.mjs";

const FIXTURES = fileURLToPath(new URL("./fixtures/blog/posts", import.meta.url));
const show = (ps) => ps.map((p) => `${p.from}: ${p.kind} "${p.ref}" → ${p.answer}`).join("\n");

function built(posts) {
  const site = mkdtempSync(join(tmpdir(), "site-"));
  cpSync(PUBLIC, site, { recursive: true });
  write(duePosts(posts, new Date("2100-01-01T00:00:00Z")), site);
  return site;
}

test("every address on the built site is served as it is (real articles)", () => {
  const site = built(readPosts());
  try { assert.equal(show(addressProblems(site)), ""); } finally { rmSync(site, { recursive: true, force: true }); }
});

test("every address on the built site is served as it is (sample articles)", () => {
  // The real articles too: the home and field pages link to them.
  const site = built([...readPosts(), ...readPosts(FIXTURES)]);
  try { assert.equal(show(addressProblems(site)), ""); } finally { rmSync(site, { recursive: true, force: true }); }
});

test("the Pages rules the check uses", () => {
  const site = mkdtempSync(join(tmpdir(), "routes-"));
  try {
    mkdirSync(join(site, "folder"));
    for (const f of ["index.html", "file.html", "folder/index.html"]) writeFileSync(join(site, f), "");
    writeFileSync(join(site, "_redirects"), "/old /file 301\n");
    assert.equal(route(site, "/"), "200");
    assert.equal(route(site, "/file"), "200");
    assert.equal(route(site, "/file.html"), "redirect /file");
    assert.equal(route(site, "/file/"), "redirect /file");
    assert.equal(route(site, "/folder"), "redirect /folder/");
    assert.equal(route(site, "/folder/"), "200");
    assert.equal(route(site, "/index.html"), "redirect /");
    assert.equal(route(site, "/old"), "redirect /file");
    assert.equal(route(site, "/gone"), "404");
    // the two mistakes Search Console found, caught by the check
    writeFileSync(join(site, "index.html"), '<link rel="canonical" href="https://opalswift.com/"/><a href="file.html">x</a><a href="/folder">y</a>');
    const found = addressProblems(site).map((p) => `${p.ref} ${p.answer}`);
    assert.deepEqual(found, ["file.html redirect /file", "/folder redirect /folder/"]);
  } finally { rmSync(site, { recursive: true, force: true }); }
});
