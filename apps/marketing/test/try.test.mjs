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
