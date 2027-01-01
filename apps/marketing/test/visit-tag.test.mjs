// public/visit-tag.js: the ?from= tag on a shared link reaches sign-up even when the visitor
// looks around first. Run: pnpm -C apps/marketing test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";

const pub = new URL("../public/", import.meta.url);
const read = (f) => readFileSync(new URL(f, pub), "utf8");
const SIGNUP = "https://app.opalswift.com/signup";
const FORM = "https://app.opalswift.com/create-studio";

function visit({ path = "/", search = "", hash = "" } = {}) {
  const on = {};
  const window = {};
  // No localStorage or cookies here: using either would throw.
  vm.runInNewContext(read("visit-tag.js"), {
    window, URL, URLSearchParams, location: { origin: "https://opalswift.com", pathname: path, search, hash },
    document: { addEventListener: (type, fn) => { on[type] = fn; } },
  });
  const press = (href) => { const link = { href }; on.click({ target: { closest: () => link } }); return link.href; };
  return { tagged: window.opalVisitTag, press };
}
const open = (href) => { const u = new URL(href); return visit({ path: u.pathname, search: u.search, hash: u.hash }); };

test("the tag goes on sign-up links, here and after looking around", () => {
  const first = visit({ search: "?lang=en&from=Status" });
  assert.equal(first.press(SIGNUP), `${FORM}?from=status&start=1`);
  const blog = first.press("https://opalswift.com/blog?lang=en");
  assert.equal(blog, "https://opalswift.com/blog?lang=en&visit=status");
  const back = open(blog).press("https://opalswift.com/?from=classes#contact");
  assert.equal(back, "https://opalswift.com/?from=classes&visit=status#contact");
  assert.equal(open(back).tagged(`${SIGNUP}?lang=en`), `${FORM}?lang=en&from=status&start=1`);
});

test("a jump within the page stays one", () => {
  const v = visit({ search: "?from=status" });
  for (const href of ["https://opalswift.com/?from=status#prices", "https://opalswift.com/#prices"]) assert.equal(v.press(href), href);
});

test("the blog's next page keeps the tag, though its link jumps to the list", () => {
  const v = visit({ path: "/blog", search: "?visit=status" });
  assert.equal(v.press("https://opalswift.com/blog?page=2#posts"), "https://opalswift.com/blog?page=2&visit=status#posts");
});

test("a field page keeps its kind of business beside the tag, and a second press changes nothing", () => {
  const v = visit({ search: "?from=status" });
  const once = v.press(`${SIGNUP}?from=photographer`);
  assert.equal(once, `${FORM}?from=status&field=photographer&start=1`);
  assert.equal(v.press(FORM), `${FORM}?from=status&start=1`);
  assert.equal(v.press(once), once);
});

test("no tag, a made-up one, other links and the contact form's page name are left alone", () => {
  for (const v of [visit(), visit({ search: "?from=<b>" }), visit({ search: `?from=${"x".repeat(41)}` }), visit({ search: "?from=classes", hash: "#contact" })]) {
    assert.equal(v.press(`${SIGNUP}?from=photographer`), `${SIGNUP}?from=photographer`);
  }
  const v = visit({ search: "?from=status" });
  for (const href of ["https://app.opalswift.com", "mailto:a@example.com", "https://evil.example/signup", `${SIGNUP}s`]) assert.equal(v.press(href), href);
});

test("nothing is kept on the visitor's device", () => {
  assert.doesNotMatch(read("visit-tag.js"), /localStorage|sessionStorage|document\.cookie|indexedDB/);
});

test("every page has it, and the scripts that open sign-up themselves ask it", () => {
  assert.match(read("topbar.js"), /visitTag\.src = '\/visit-tag\.js'/);
  for (const f of readdirSync(pub).filter((n) => n.endsWith(".html"))) assert.match(read(f), /src="\/(visit-tag|topbar)\.js"/, f);
  // The blog's pages are made in two places: the live list, and the built articles and English blog.
  for (const f of ["server/blog-pages.js", "scripts/build-blog.mjs"]) assert.match(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), /<script src="\/visit-tag\.js" defer><\/script>/, f);
  for (const f of ["start-box.js", "try.js"]) assert.match(read(f), /window\.opalVisitTag\(url\)/, f);
});
