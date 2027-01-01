// Every page of opalswift.com can be read and used without a mouse: the links at the very top,
// one main part, the shared /base.css, real links and buttons, and pictures with a description
// (empty when the picture only decorates). The colours and the rest are checked in a browser by
// apps/web/e2e/example-studios/site-pages.spec.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../public");
const pages = readdirSync(dir).filter((f) => f.endsWith(".html")).map((f) => [f, readFileSync(join(dir, f), "utf8")]);

test("there are pages to check", () => assert.ok(pages.length >= 24));

for (const [name, html] of pages) {
  test(`${name}: the top links, one main part and the shared styles`, () => {
    const body = html.slice(html.search(/<body[^>]*>/));
    const first = body.match(/<(a|button|input|select|textarea)\b[^>]*>/)[0];
    const target = first.match(/href="#([\w-]+)"/)?.[1];
    assert.ok(target, `the first thing the keyboard reaches must be "Skip to main content", not ${first}`);
    assert.equal((html.match(/<main\b/g) || []).length, 1, "one <main>");
    assert.match(html, new RegExp(`<main\\b[^>]*\\bid="${target}"[^>]*tabindex="-1"`), "the skip link goes to <main>");
    const sheets = [...html.slice(0, html.indexOf("</head>")).matchAll(/<link rel="stylesheet" href="(\/[^"]+)"|<\/style>/g)].map((m) => m[1] || "style");
    assert.equal(sheets.at(-1), "/base.css", "/base.css comes last, so its focus mark wins");
  });

  test(`${name}: the accessibility statement is linked at the top and at the bottom`, () => {
    assert.equal((html.match(/href="\/accessibility"[^>]*>הצהרת נגישות</g) || []).length >= 2, true);
  });

  test(`${name}: links are links, pictures have alt, small words use the readable colours`, () => {
    assert.doesNotMatch(html, /onclick="location/, "use <a href>, which the keyboard and screen readers know");
    for (const [img] of html.matchAll(/<img\b[^>]*>/g)) assert.match(img, /\balt="/, img);
    assert.doesNotMatch(html, /[{;"\s]color:var\(--indigo\)/, "for words use --indigo-text");
    assert.doesNotMatch(html, /outline:\s*(none|0)\b/, "keep the focus mark");
  });
}

const linear = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const light = (hex) => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16))).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

test("words on the brand's colours, and large words made of them, are dark enough to read", () => {
  const base = readFileSync(join(dir, "base.css"), "utf8");
  const colours = (name) => base.match(new RegExp(`${name}:linear-gradient\\(([^)]*)\\)`))[1].match(/#[0-9A-F]{6}/gi);
  for (const c of colours("--opal-fill")) assert.ok(contrast(c, "#FFFFFF") >= 4.5, `white words on ${c}`);
  for (const c of colours("--opal-words")) assert.ok(contrast(c, "#F7F8FC") >= 3, `large words in ${c}`);

  // Every rule that puts words on or in the lighter --opal has its darker one in /base.css.
  const darker = [...base.matchAll(/^([^{}\n]+)\{background-image:var\(--opal-(?:fill|words)\)\}/gm)].flatMap((m) => m[1].split(","));
  const noWords = [".logo", ".card .ic"]; // the logo, and an icon on its own
  const sheets = [...pages, ...readdirSync(dir).filter((f) => f.endsWith(".css") && f !== "base.css").map((f) => [f, readFileSync(join(dir, f), "utf8")])];
  for (const [name, css] of sheets)
    for (const [, selector] of css.matchAll(/(?:^|[}\n;>])\s*([.\w][^{}<;]*)\{[^}]*(?:var\(--opal\)|linear-gradient\([^)]*var\(--teal\))[^}]*(?:[;{]color:(?:#fff|transparent)|text-fill-color)[^}]*\}/g))
      for (const one of selector.split(",").map((s) => s.trim())) assert.ok([...darker, ...noWords].includes(one), `${name}: add ${one} to --opal-fill or --opal-words in /base.css`);
});

test("the language button says what it is and which language is on", () => {
  for (const file of ["index.html", "topbar.js"]) {
    const s = readFileSync(join(dir, file), "utf8");
    assert.match(s, /class="lang-toggle" role="group" data-he-label="שפה" data-en-label="Language"/, file);
    assert.match(s, /id="btn-en" lang="en" aria-label="EN, English"/, file);
    assert.match(s, /aria-pressed/, file);
  }
});

test("the contact form answers on the page, not in a pop-up", () => {
  const html = readFileSync(join(dir, "index.html"), "utf8");
  assert.doesNotMatch(html, /\balert\(/);
  assert.match(html, /id="form-error" role="alert"/);
  assert.match(html, /id="form-success" tabindex="-1"/);
});

test("a wide table in the blog can be scrolled with the keyboard, and an empty corner isn't a heading", async () => {
  const { renderArticle } = await import("../server/blog-markdown.js");
  for (const [lang, name] of [["en", "Table, scrolls sideways"], ["he", "טבלה, אפשר לגלול לצדדים"]]) {
    const out = renderArticle("|  | A |\n|---|---|\n| b | 1 |\n", { lang });
    const html = typeof out === "string" ? out : out.html;
    assert.ok(html.includes(`<div class="tw" role="group" tabindex="0" aria-label="${name}"><table>`), html);
    assert.ok(html.includes('<tr><td></td><th scope="col">A</th></tr>'), html);
  }
});

test("field pages: words with quote marks are the founder's own, never an unnamed customer's (31 Dec 2026)", () => {
  const dir = new URL("../public/", import.meta.url);
  let seen = 0;
  for (const f of readdirSync(dir).filter((name) => name.endsWith(".html"))) {
    const html = readFileSync(new URL(f, dir), "utf8");
    assert.doesNotMatch(html, /What freelancers tell us|In their words|מה עצמאים מספרים לנו|במילים שלהם/, f);
    if (html.includes('data-en="Sound familiar?"')) seen += 1;
    for (const [quote] of html.matchAll(/<blockquote[\s\S]*?<\/blockquote>\s*(?:<div class="attr">[\s\S]*?<\/div>)?/g)) {
      assert.ok(quote.includes("OpalSwift founder"), `${f}: a quote needs the name of who said it`);
    }
  }
  assert.equal(seen, 16);
});

// It works, but OpalSwift switches it on for each studio (feature billing:photo_shop, 'opt_in').
// When studios get it by themselves, drop the "ask us" here and on both pages.
test("the private photo shop is offered as live, and says how to get it (1 Jan 2027)", () => {
  const offers = [...new Map(pages).get("index.html").matchAll(/<h3[^>]*data-en="Private photo shop"[\s\S]*?<\/div><\/div>/g)].map(([m]) => m);
  offers.push(...[...new Map(pages).get("photographer.html").matchAll(/<li>.*Private photo shop.*<\/li>/g)].map(([m]) => m));
  assert.equal(offers.length, 2);
  for (const offer of offers) {
    assert.doesNotMatch(offer, /coming soon|בקרוב/i);
    assert.match(offer, /ask us to switch it on/i);
    assert.match(offer, /ונפעיל לכם/);
  }
});
