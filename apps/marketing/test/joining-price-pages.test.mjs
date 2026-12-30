// Bug, 30 Dec 2026: during the launch offer the website's own text still said the normal prices
// (₪199 a month, ₪2,388 a year, "you save ₪360"), because only a script added the offer. Search
// engines, link previews and browsers that block scripts read that text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { htmlFiles } from "../scripts/email-off.mjs";
import { withOffer, wrongOffer } from "../scripts/joining-price-pages.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(HERE, "../public");
const LAST_MINUTE = new Date("2027-01-31T21:59:00Z"); // 23:59 in Israel
const ENDED = new Date("2027-01-31T22:00:00Z"); // midnight in Israel
const pages = htmlFiles(PUBLIC)
  .map((f) => [f.slice(PUBLIC.length + 1), readFileSync(f, "utf8")])
  .filter(([, html]) => html.includes("data-bill-scope"));

/** What a reader without scripts gets from the price card on. */
const text = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
const card = (html) => text(html.slice(html.indexOf("<div data-bill-scope"), html.indexOf("data-price-note")));

test("bug: the pages' own text said the normal price during the offer (30 Dec 2026)", () => {
  assert.ok(pages.length > 10);
  for (const [name, html] of pages) {
    assert.match(card(html), /199 ₪/, `${name}: the page in git keeps the normal price`);
    const out = withOffer(html, LAST_MINUTE);
    assert.match(card(out), /149 ₪/, name);
    assert.match(card(out), /1,788 ₪ לשנה הראשונה/, name);
    assert.match(card(out), /31 בינואר/, name);
    assert.doesNotMatch(card(out), /199|360/, name);
    assert.doesNotMatch(out, /₪99\b|\b99 ₪/, `${name}: the private price is never public`);
    assert.equal(withOffer(out, LAST_MINUTE), out, `${name}: writing it twice changes nothing`);
  }
});

test("the home page's opening line, closing line and FAQ say the offer too", () => {
  const out = withOffer(pages.find(([n]) => n === "index.html")[1], LAST_MINUTE);
  assert.match(out, /data-joining-line="hero" data-normal-hidden [^>]*>[^<]*149[^<]*1,788/);
  assert.match(out, /data-joining-line="final"[^>]*>[^<]*149/);
  assert.doesNotMatch(out, /data-joining-faq hidden/);
});

test("from midnight in Israel after the last day, the pages go out with the normal prices", () => {
  for (const [name, html] of pages) assert.equal(withOffer(html, ENDED), html, name);
});

test("a changed price card stops the build instead of keeping the old price", () => {
  const html = pages[0][1].replace('class="bill-switch"', 'class="bill-switch-new"');
  assert.throws(() => withOffer(html, LAST_MINUTE), /found 0 of 1/);
});

test("a scheduled run deploys only when the live page's offer isn't today's", () => {
  const [, html] = pages[0];
  const during = withOffer(html, LAST_MINUTE);
  assert.equal(wrongOffer(during, LAST_MINUTE), null);
  assert.match(wrongOffer(during, ENDED), /no offer runs today/);
  assert.match(wrongOffer(html, LAST_MINUTE), /carries no offer/);
  assert.equal(wrongOffer(html, ENDED), null);
});

test("the deploy writes the offer before it fingerprints and uploads, then checks the live page", () => {
  const yml = readFileSync(join(HERE, "../../../.github/workflows/deploy-marketing.yml"), "utf8");
  const at = (s) => { const i = yml.indexOf(s); assert.ok(i > 0, s); return i; };
  const write = at("run: node scripts/joining-price-pages.mjs\n");
  assert.ok(write < at("run: node scripts/asset-versions.mjs"));
  assert.ok(write < at("wrangler pages deploy public"));
  assert.ok(at("joining-price-pages.mjs --verify-live") > at("wrangler pages deploy public"));
  assert.match(yml, /steps\.offer\.outputs\.stale == 'true'/);
});
