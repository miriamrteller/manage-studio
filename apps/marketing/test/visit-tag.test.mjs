// public/visit-tag.js: the ?from= tag on a shared link reaches sign-up however long the visitor
// looks around first. Run: pnpm -C apps/marketing test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";

const pub = new URL("../public/", import.meta.url);
const read = (f) => readFileSync(new URL(f, pub), "utf8");
const SIGNUP = "https://app.opalswift.com/signup";

function visit({ search = "", hash = "", store = {}, blocked = false } = {}) {
  const on = {};
  const no = () => { throw new Error("blocked"); };
  const window = {};
  vm.runInNewContext(read("visit-tag.js"), {
    window, URL, URLSearchParams, Date, JSON, location: { search, hash },
    document: { addEventListener: (type, fn) => { on[type] = fn; } },
    localStorage: blocked ? { getItem: no, setItem: no, removeItem: no } : {
      getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; },
    },
  });
  const press = (href) => { const link = { href }; on.click({ target: { closest: () => link } }); return link.href; };
  return { tagged: window.opalVisitTag, press, store };
}

test("the tag goes on sign-up links, here and on a later visit", () => {
  const first = visit({ search: "?lang=en&from=Status" });
  assert.equal(first.press(SIGNUP), `${SIGNUP}?from=status&start=1`);
  const later = visit({ store: first.store });
  assert.equal(later.press(SIGNUP), `${SIGNUP}?from=status&start=1`);
  assert.equal(later.tagged(`${SIGNUP}?lang=en`), `${SIGNUP}?lang=en&from=status&start=1`);
});

test("a field page keeps its kind of business beside the tag, and a second press changes nothing", () => {
  const v = visit({ search: "?from=status" });
  const once = v.press(`${SIGNUP}?from=photographer`);
  assert.equal(once, `${SIGNUP}?from=status&field=photographer&start=1`);
  const form = "https://app.opalswift.com/create-studio";
  assert.equal(v.press(form), `${form}?from=status&start=1`);
  assert.equal(v.press(once), once);
});

test("no tag, a made-up one, other links and the contact form's page name are left alone", () => {
  for (const v of [visit(), visit({ search: "?from=<b>" }), visit({ search: `?from=${"x".repeat(41)}` }), visit({ search: "?from=classes", hash: "#contact" })]) {
    assert.equal(v.press(`${SIGNUP}?from=photographer`), `${SIGNUP}?from=photographer`);
    assert.deepEqual(v.store, {});
  }
  const v = visit({ search: "?from=status" });
  for (const href of ["https://app.opalswift.com", "https://opalswift.com/blog", "https://evil.example/signup", `${SIGNUP}s`]) assert.equal(v.press(href), href);
});

test("after 30 days it is forgotten; with storage blocked it still works on the page", () => {
  const old = { os_visit_from: JSON.stringify({ tag: "status", at: Date.now() - 31 * 86400000 }) };
  const v = visit({ store: old });
  assert.equal(v.press(SIGNUP), SIGNUP);
  assert.deepEqual(v.store, {});
  assert.equal(visit({ search: "?from=status", blocked: true }).press(SIGNUP), `${SIGNUP}?from=status&start=1`);
});

test("every page has it, and the scripts that open sign-up themselves ask it", () => {
  assert.match(read("topbar.js"), /visitTag\.src = '\/visit-tag\.js'/);
  for (const f of readdirSync(pub).filter((n) => n.endsWith(".html"))) assert.match(read(f), /src="\/(visit-tag|topbar)\.js"/, f);
  for (const f of ["start-box.js", "try.js"]) assert.match(read(f), /window\.opalVisitTag\(url\)/, f);
});
