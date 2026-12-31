// The blog builder (scripts/build-blog.mjs): every article is checked before it
// can go live, only articles whose time has come are published, and the pages
// carry honest dates, both languages and the pen-name note.
// The fixtures are the two sample articles shown to the owner (not live posts).
// Run: pnpm -C apps/marketing test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  readPosts, validate, duePosts, render, write, israelTime, isoIsrael, parseArticle, PUBLIC,
  liveManifest, missingFrom, blogUrls,
} from "../scripts/build-blog.mjs";

const FIXTURES = fileURLToPath(new URL("./fixtures/blog/posts", import.meta.url));
const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const at = (iso) => new Date(iso);

function copyFixtures() {
  const dir = mkdtempSync(join(tmpdir(), "blog-"));
  cpSync(FIXTURES, dir, { recursive: true });
  return dir;
}
function problemsAfter(edit) {
  const dir = copyFixtures();
  try {
    edit(dir);
    return readPosts(dir).flatMap(validate).join("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const editFile = (dir, rel, fn) => writeFileSync(join(dir, rel), fn(readFileSync(join(dir, rel), "utf8")));

test("the articles in the repo all pass the checks", () => {
  assert.doesNotThrow(() => duePosts(readPosts(), at("2100-01-01T00:00:00Z")));
});

test("the sample articles pass the checks", () => {
  assert.deepEqual(readPosts(FIXTURES).flatMap(validate), []);
});

test("Israel time, winter and summer", () => {
  assert.equal(israelTime("2026-12-24 08:00").toISOString(), "2026-12-24T06:00:00.000Z");
  assert.equal(israelTime("2027-07-01 18:00").toISOString(), "2027-07-01T15:00:00.000Z");
  assert.equal(isoIsrael(israelTime("2026-12-24 18:00")), "2026-12-24T18:00:00+02:00");
  assert.throws(() => israelTime("24/12/2026"));
});

test("an article goes live only once its time has passed, newest first", () => {
  const posts = readPosts(FIXTURES);
  assert.equal(duePosts(posts, at("2026-12-24T07:59:00+02:00")).length, 0);
  assert.deepEqual(Object.keys(render([])), [], "no blog pages at all before the first article");
  assert.deepEqual(duePosts(posts, at("2026-12-24T08:00:00+02:00")).map((p) => p.slug), ["reminder-letters-trial"]);
  assert.deepEqual(duePosts(posts, at("2026-12-24T18:30:00+02:00")).map((p) => p.slug), ["simple-photography-quote", "reminder-letters-trial"]);
});

test("pages: both languages linked to each other, real date, pen-name note, no lawyer marks", () => {
  const files = render(duePosts(readPosts(FIXTURES), at("2026-12-25T00:00:00+02:00")));
  for (const f of ["blog.html", "en/blog.html", "blog/authors/yoni.html", "en/blog/authors/ruth.html", "blog/reminder-letters-trial.html", "en/blog/simple-photography-quote.html"])
    assert.ok(files[f], `${f} is built`);
  const he = files["blog/reminder-letters-trial.html"];
  assert.match(he, /<html lang="he" dir="rtl">/);
  assert.match(he, /hreflang="en" href="https:\/\/opalswift.com\/en\/blog\/reminder-letters-trial"/);
  assert.match(he, /rel="canonical" href="https:\/\/opalswift.com\/blog\/reminder-letters-trial"/);
  assert.match(he, /"datePublished":"2026-12-24T08:00:00\+02:00"/);
  assert.match(he, /יוני ט\. הוא שם עט של צוות OpalSwift/);
  const en = files["en/blog/simple-photography-quote.html"];
  assert.match(en, /Ruth S\. is a pen name of the OpalSwift team/);
  assert.match(en, /drafted with AI's help/);
  assert.match(files["blog/simple-photography-quote.html"], /רות ס\. היא שם עט/);
  for (const html of Object.values(files)) assert.ok(!html.includes("[["), "no [[...]] marks on a page");
});

test("checks: each broken rule stops the build", () => {
  const yoni = "reminder-letters-trial";
  const cases = [
    [(d) => rmSync(join(d, yoni, "en.md")), /en\.md is missing/],
    [(d) => editFile(d, `${yoni}/en.md`, (s) => s.replace("Rise in payment rate", "Rise [[LAWYER: confirm]]")), /\[\[\.\.\.\]\] mark/],
    [(d) => editFile(d, `${yoni}/he.md`, (s) => s.replace("רשות המסים הבריטית בדקה", "רשות המסים הבריטית, עם YPay, בדקה")), /provider "YPay"/],
    [(d) => editFile(d, `${yoni}/en.md`, (s) => s.replace("one tap.", "one tap for ₪229.")), /prices stay off the site/],
    [(d) => editFile(d, `${yoni}/en.md`, (s) => s.replace("one tap.", "one tap!")), /never uses exclamation marks/],
    [(d) => editFile(d, `${yoni}/en.md`, (s) => s.replace("one tap.", "one tap 🎉")), /never uses emojis/],
    [(d) => editFile(d, `${yoni}/en.md`, (s) => s.replace("## Sources", "## Reading")), /needs a "## Sources" section/],
    [(d) => { for (const l of ["he", "en"]) editFile(d, `${yoni}/${l}.md`, (s) => s.replace("2026-12-24 08:00", "2026-12-24 18:00")); }, /yoni publishes at 08:00/],
    [(d) => editFile(d, `${yoni}/en.md`, (s) => s.replace("2026-12-24 08:00", "2026-12-25 08:00")), /publish must be the same/],
    [(d) => rmSync(join(d, yoni, "cover.png")), /cover\.png is missing/],
    [(d) => editFile(d, `${yoni}/en.md`, (s) => s.replace("author: yoni", "author: yoni\ntaxOrLegal: true")), /notes\.md naming their item/],
  ];
  for (const [edit, expected] of cases) assert.match(problemsAfter(edit), expected);
});

test("front matter is required", () => {
  assert.throws(() => parseArticle("no front matter"), /missing front matter/);
});

test("written site: every link resolves, sitemap lists the blog", () => {
  const root = mkdtempSync(join(tmpdir(), "site-"));
  const site = join(root, "public");
  try {
    cpSync(PUBLIC, site, { recursive: true });
    // The home and field pages link to the real articles, so the link check needs their folder.
    cpSync(join(PUBLIC, "../blog/posts"), join(root, "blog/posts"), { recursive: true });
    const files = write(duePosts(readPosts(FIXTURES), at("2026-12-25T00:00:00+02:00")), site);
    assert.ok(Object.keys(files).length > 0);
    assert.ok(existsSync(join(site, "blog/covers/reminder-letters-trial.png")));
    const live = JSON.parse(readFileSync(join(site, "blog/live.json"), "utf8"));
    assert.deepEqual(live.slugs, ["reminder-letters-trial", "simple-photography-quote"], "the deploy publishes live.json for the next scheduled run");
    const sitemap = readFileSync(join(site, "sitemap.xml"), "utf8");
    assert.match(sitemap, /<loc>https:\/\/opalswift.com\/blog<\/loc>/);
    assert.match(sitemap, /<loc>https:\/\/opalswift.com\/en\/blog\/simple-photography-quote<\/loc>/);
    // Articles say when they were published or last changed; pages whose last change isn't recorded don't guess.
    for (const u of ["blog/simple-photography-quote", "en/blog/simple-photography-quote"]) {
      assert.match(sitemap, new RegExp(`/${u}</loc><lastmod>2026-12-24T18:00:00\\+02:00</lastmod>`));
    }
    assert.ok(!/<loc>https:\/\/opalswift.com\/(en\/)?blog<\/loc><lastmod>/.test(sitemap));
    execFileSync("node", [join(REPO, "scripts/ci/check-marketing-links.mjs"), site], { stdio: "pipe" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// GitHub can delay or drop a scheduled run, so the schedule publishes whatever
// the live site is missing, however late, instead of "due in the last 2 hours".
test("schedule: a due article missing from the live site is published, however late", () => {
  const posts = readPosts(FIXTURES);
  const due = duePosts(posts, at("2026-12-26T12:00:00Z")); // two days after both
  assert.equal(due.length, 2);
  const slugs = (list) => list.map((p) => p.slug).sort();
  assert.deepEqual(slugs(missingFrom(due, "")), slugs(due), "no live.json yet: both missing");
  assert.deepEqual(slugs(missingFrom(due, "not json")), slugs(due));
  assert.deepEqual(missingFrom(due, liveManifest(due)), [], "after the deploy nothing is missing");
  const one = liveManifest(due.filter((p) => p.slug === "reminder-letters-trial"));
  assert.deepEqual(slugs(missingFrom(due, one)), ["simple-photography-quote"]);
});

// Google Search Console, 24 Dec 2026, "Page with redirect": the front pages were
// built as blog/index.html, which Cloudflare Pages answers at /blog with a
// redirect to /blog/, while the canonical, hreflang, sitemap and every link said
// /blog. Built as blog.html, /blog is served as it is.
test("bug: blog front page canonical is redirected (Search Console 24 Dec 2026)", () => {
  const files = render(duePosts(readPosts(FIXTURES), at("2026-12-25T00:00:00+02:00")));
  assert.ok(!files["blog/index.html"] && !files["en/blog/index.html"], "no blog/index.html: Pages would redirect /blog to /blog/");
  assert.match(files["blog.html"], /rel="canonical" href="https:\/\/opalswift.com\/blog"/);
  assert.match(files["en/blog.html"], /rel="canonical" href="https:\/\/opalswift.com\/en\/blog"/);
  assert.deepEqual(blogUrls(files).filter((u) => u.endsWith("/blog")), ["https://opalswift.com/blog", "https://opalswift.com/en/blog"]);
});

test("an updated article shows both dates, to readers and to Google", () => {
  const dir = copyFixtures();
  try {
    for (const l of ["he", "en"]) editFile(dir, `reminder-letters-trial/${l}.md`, (s) => s.replace("publish: 2026-12-24 08:00", "publish: 2026-12-24 08:00\nupdated: 2027-01-03 09:00"));
    const html = render(duePosts(readPosts(dir)))["en/blog/reminder-letters-trial.html"];
    assert.match(html, /"datePublished":"2026-12-24T08:00:00\+02:00","dateModified":"2027-01-03T09:00:00\+02:00"/);
    assert.match(html, /24 December 2026<\/time> · Updated <time datetime="2027-01-03T09:00:00\+02:00">3 January 2027/);
    assert.match(html, /"@type":"BreadcrumbList"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.match(problemsAfter((d) => editFile(d, "reminder-letters-trial/he.md", (s) => s.replace("publish: 2026-12-24 08:00", "publish: 2026-12-24 08:00\nupdated: 2026-12-01 08:00"))), /updated must be the same[\s\S]*updated is before publish/);
});

test("articles link to other live articles, never to one whose time hasn't come", () => {
  const posts = duePosts(readPosts(FIXTURES));
  const early = render(posts, at("2026-12-24T12:00:00+02:00"));
  assert.doesNotMatch(early["blog/reminder-letters-trial.html"], /class="related"/, "the other article is still scheduled");
  const later = render(posts, at("2026-12-25T00:00:00+02:00"));
  for (const base of ["blog", "en/blog"]) assert.match(later[`${base}/reminder-letters-trial.html`], new RegExp(`class="related"[\\s\\S]*href="/${base}/simple-photography-quote"`));
  assert.doesNotMatch(later["blog/reminder-letters-trial.html"], /<!--at:/);
});

test("official amounts are allowed in tax articles only", () => {
  const tax = (s) => s.replace("one tap.", "one tap under ₪122,833.").replace(/^author:/m, "taxOrLegal: true\nauthor:");
  assert.doesNotMatch(problemsAfter((d) => { for (const l of ["he", "en"]) editFile(d, `reminder-letters-trial/${l}.md`, tax); }), /prices stay off/);
});

test("every article ends with the email box, and a working button without JavaScript", () => {
  const files = render(duePosts(readPosts()));
  const articles = Object.entries(files).filter(([path]) => /blog\/[^/]+\.html$/.test(path) && !/blog\/index\.html$/.test(path));
  assert.ok(articles.length > 0);
  for (const [path, html] of articles) {
    const lang = path.includes("en/") ? "en" : "he";
    assert.ok(html.includes(`<div class="hero-cta"><a class="btn btn-primary" href="https://app.opalswift.com/signup?from=blog&amp;lang=${lang}">`), path);
    assert.equal(html.split('<script src="/start-box.js" defer></script>').length, 2, path);
  }
});
