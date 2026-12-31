// "From our blog" on the home and field pages: every link goes to an article that is already
// live, in both languages, under the article's own title.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPosts, duePosts, PUBLIC } from "../scripts/build-blog.mjs";

const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

test("blog links on the home and field pages match live articles", () => {
  const live = new Map(duePosts(readPosts(), new Date()).map((p) => [p.slug, p]));
  for (const page of ["index", "photographer", "classes", "skins"]) {
    const section = readFileSync(join(PUBLIC, `${page}.html`), "utf8").match(/<section class="reading"[\s\S]*?<\/section>/)?.[0] ?? "";
    const links = [...section.matchAll(/<li><a href="\/blog\/([\w-]+)" data-he-href="\/blog\/([\w-]+)" data-en-href="\/en\/blog\/([\w-]+)" data-he="([^"]*)" data-en="([^"]*)">([^<]*)</g)];
    assert.ok(links.length >= 4, `${page}.html: blog links are missing`);
    for (const [, slug, he, en, heTitle, enTitle, shown] of links) {
      const post = live.get(slug);
      assert.ok(post, `${page}.html links to ${slug}, which isn't live`);
      assert.deepEqual([he, en], [slug, slug]);
      assert.equal(unescape(heTitle), post.lang.he.meta.title);
      assert.equal(unescape(enTitle), post.lang.en.meta.title);
      assert.equal(shown, heTitle);
    }
  }
});

test("the link check accepts an article in the repo and still refuses one that isn't", () => {
  const root = mkdtempSync(join(tmpdir(), "links-"));
  const check = (href) => {
    writeFileSync(join(root, "public/index.html"), `<a href="${href}">x</a>`);
    return spawnSync("node", [join(PUBLIC, "../../../scripts/ci/check-marketing-links.mjs"), join(root, "public")]).status;
  };
  try {
    for (const d of ["public", "blog/posts/real-one"]) mkdirSync(join(root, d), { recursive: true });
    writeFileSync(join(root, "blog/posts/real-one/he.md"), "");
    assert.equal(check("/blog/real-one"), 0);
    assert.equal(check("/en/blog/real-one"), 0);
    assert.equal(check("/blog/no-such-one"), 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
