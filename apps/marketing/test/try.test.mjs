// "Try it" example studios (public/try.js, scripts/build-try.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { EXAMPLE_STUDIOS, demosInTryJs } from "../scripts/build-try.mjs";

const PUBLIC = fileURLToPath(new URL("../public/", import.meta.url));
const source = readFileSync(join(PUBLIC, "try.js"), "utf8");

/** Runs try.js with just enough of a browser to read what it defines. */
function load() {
  const noop = () => {};
  const el = () => ({ appendChild: noop, setAttribute: noop, addEventListener: noop, classList: { add: noop, contains: () => false } });
  const window = {};
  const sandbox = {
    window,
    document: { createElement: el, head: el(), body: el(), readyState: "complete", querySelectorAll: () => [], querySelector: () => null, documentElement: { lang: "en", classList: { add: noop, remove: noop } } },
    location: { pathname: "/", origin: "https://opalswift.com" },
    history: { pushState: noop, back: noop },
    MutationObserver: class { observe() {} },
    fetch: () => new Promise(noop),
  };
  vm.runInNewContext(source, sandbox);
  return window.OpalTry;
}

test("every edition with Try it has its page, and that page loads try.js", () => {
  const { editions } = load();
  for (const slug of Object.keys(editions)) {
    const page = join(PUBLIC, `${slug}.html`);
    assert.ok(existsSync(page), `${slug}.html is missing`);
    assert.match(readFileSync(page, "utf8"), /<script src="\/try\.js" defer><\/script>/, `${slug}.html doesn't load try.js`);
  }
});

test("the home page and Choose your field load try.js", () => {
  for (const page of ["index.html", "skins.html"]) {
    assert.match(readFileSync(join(PUBLIC, page), "utf8"), /<script src="\/try\.js" defer><\/script>/, page);
  }
});

test("try.js opens only example studios that build-try.mjs builds", () => {
  for (const id of demosInTryJs(source)) assert.ok(EXAMPLE_STUDIOS[id], `${id} is not built`);
});

test("every word in the Try it window is in English and Hebrew", () => {
  const he = [...source.matchAll(/\bhe: '([^']*)'/g)].map((m) => m[1]);
  const en = [...source.matchAll(/\ben: '([^']*)'/g)].map((m) => m[1]);
  assert.equal(he.length, en.length);
  assert.ok(he.every((w) => /[\u0590-\u05FF]/.test(w)), "every Hebrew text is in Hebrew");
});

test("/try/ is locked down: own files only, framed only by the site, not indexed", () => {
  const headers = readFileSync(join(PUBLIC, "_headers"), "utf8");
  const block = headers.split(/\n(?=\S)/).find((b) => b.startsWith("/try/*"));
  assert.ok(block, "_headers has a /try/* block");
  assert.match(block, /connect-src 'self'/);
  assert.match(block, /frame-ancestors 'self'/);
  assert.match(block, /form-action 'none'/);
  assert.match(block, /X-Robots-Tag: noindex/);
});

test("the example button can't be mistaken for 'Try it free', the real trial", () => {
  const en = /tryIt: '([^']*)'/.exec(source.slice(source.indexOf("en: {")))[1];
  const he = /tryIt: '([^']*)'/.exec(source.slice(source.indexOf("he: {", source.indexOf("var COPY"))))[1];
  assert.equal(en, "See an example");
  assert.equal(he, "לראות דוגמה");
  assert.doesNotMatch(en, /\btry\b/i);
  assert.doesNotMatch(he, /נסו|לנסות|ניסיון/);
});

test("each field page with a tour video has its picture to replace, and every video file is there and small", async () => {
  const videos = /var VIDEOS = \{([^}]*)\}/.exec(source);
  assert.ok(videos, "try.js: VIDEOS not found");
  const pairs = [...videos[1].matchAll(/'?([\w-]+)'?:\s*'(\w+)'/g)].map((m) => [m[1], m[2]]);
  assert.ok(pairs.length > 0);
  const { statSync } = await import("node:fs");
  const recorder = readFileSync(fileURLToPath(new URL("../scripts/record-tour-videos.mjs", import.meta.url)), "utf8");
  for (const [slug, demo] of pairs) {
    assert.ok(EXAMPLE_STUDIOS[demo], `${demo} is not built`);
    assert.match(readFileSync(join(PUBLIC, `${slug}.html`), "utf8"), /class="hero"[\s\S]*?class="mock"/, `${slug}.html has no hero picture`);
    assert.match(recorder, new RegExp(`\\b${demo}: \\{`), `record-tour-videos.mjs has no captions for ${demo}`);
    for (const lang of ["en", "he"]) {
      for (const [file, max] of [[`tour-${demo}-${lang}-full.mp4`, 1_000_000], [`tour-${demo}-${lang}-small.mp4`, 500_000], [`tour-${demo}-${lang}.jpg`, 200_000]]) {
        const path = join(PUBLIC, "try-video", file);
        assert.ok(existsSync(path), `${file} is missing: run scripts/record-tour-videos.mjs`);
        assert.ok(statSync(path).size < max, `${file} is over ${max} bytes`);
      }
    }
  }
});

// Prevention for "the example studio couldn't be closed with Back on a phone" (27 Dec 2026):
// the window's history is one step, added on open and taken back on every way of closing.
test("the Try it window adds one history step and takes it back however it closes", () => {
  const frameTo = /function frameTo\(url\) \{[^}]*\}/.exec(source);
  assert.ok(frameTo, "try.js loads the frame through frameTo (location.replace)");
  const srcSets = [...source.matchAll(/frame\.src\s*=(?!=)/g)].length;
  assert.equal(srcSets, 1, "the frame's src is set only as frameTo's fallback (setting it adds a history step)");
  assert.equal([...source.matchAll(/history\.pushState\(/g)].length, 1, "one step, added on open");
  const cleanup = /function cleanup\(\) \{([\s\S]*?)\n  \}/.exec(source);
  assert.ok(cleanup && /history\.back\(\)/.test(cleanup[1]), "cleanup (run on every close) takes the step back");
  assert.equal([...source.matchAll(/history\.back\(\)/g)].length, 1, "and only cleanup does");
  assert.match(source, /addEventListener\('close', function \(\) \{ cleanup\(\); \}\)/, "every close runs cleanup");
});

test("on a phone the window's close button says Close in words", () => {
  assert.match(source, /class="try-close" data-act="close"><span data-k="close"><\/span>/);
});

test("the window leads to the free trial's sign-up page, for the field it was opened from", () => {
  assert.doesNotMatch(source, /beta|בטא|#contact/i);
  assert.match(source, /'https:\/\/app\.opalswift\.com\/create-studio' \+ \(field \? '\?from='/);
  const words = readFileSync(fileURLToPath(new URL("../../web/src/demo/tour/words.ts", import.meta.url)), "utf8");
  assert.doesNotMatch(words, /beta|בטא/i);
});

// Bug, 29 Dec 2026: an example studio opened as a release went out stayed blank. One of its files
// hadn't arrived, the site answered with the home page instead, and the browser kept that. The
// browser test is apps/web/e2e/example-studios (marketing-ci, job example-studios).
test("a missing example studio file has a 404 page of its own, in both languages", () => {
  const page = readFileSync(join(PUBLIC, "try", "404.html"), "utf8");
  assert.match(page, /lang="he"/);
  assert.match(page, /lang="en"/);
  assert.doesNotMatch(page, /<script/, "nothing to run: scripts written in a page are blocked under /try/");
});

test("'Opening the example studio…' stays until the example says it has started", () => {
  const hides = [...source.matchAll(/\.try-loading'\)\.hidden = true/g)];
  assert.equal(hides.length, 1);
  const progress = source.slice(source.indexOf("function onProgress("), source.indexOf("function load("));
  assert.ok(progress.includes(hides[0][0]), "hidden in onProgress, not when the frame loads: a blank page loads too");
});
