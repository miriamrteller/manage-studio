// Unit tests for functions/api/start.js and public/start-box.js: the email box beside
// "Try it free" (node --test, no dependencies).
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { onRequest, LIMITS } from "../functions/api/start.js";

const ENV = { HQ_LEAD_INGEST_URL: "https://db.example/functions/v1/crm-lead-ingest", CRM_INGEST_SECRET: "shh" };
const good = { email: "maya@example.com", news: true, language: "he", page: "dance-teacher", extra: "", open_ms: 9000 };
let calls, logged, answer;
const realFetch = globalThis.fetch;
const realError = console.error;
beforeEach(() => {
  calls = [];
  logged = [];
  answer = () => new Response('{"outcome":"created"}', { status: 201 });
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return answer();
  };
  console.error = (...a) => logged.push(a.join(" "));
});
afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
});

function post(body, headers = {}, method = "POST") {
  return new Request("https://opalswift.com/api/start", {
    method,
    body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
    headers: { origin: "https://opalswift.com", "content-type": "application/json", ...headers },
  });
}
const call = (request, env = ENV) => onRequest({ request, env });

test("an email goes to HQ's Leads with the page, the language and the tick", async () => {
  const res = await call(post(good, { "cf-connecting-ip": "203.0.113.7", "user-agent": "Phone" }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, ENV.HQ_LEAD_INGEST_URL);
  assert.equal(calls[0].init.headers.authorization, "Bearer shh");
  assert.deepEqual(calls[0].body, {
    signup: { email: "maya@example.com", page: "dance-teacher", language: "he", news: true, ip: "203.0.113.7", userAgent: "Phone" },
  });
});

test("only a real tick counts as a yes to news", async () => {
  for (const news of [false, undefined, "true", 1, null]) {
    calls = [];
    await call(post({ ...good, news }));
    assert.equal(calls[0].body.signup.news, false);
  }
});

test("a mistyped or missing email is refused and nothing is saved", async () => {
  for (const email of ["", "maya@gmail", "maya", "a b@example.com", `${"x".repeat(LIMITS.email)}@example.com`, 7]) {
    assert.equal((await call(post({ ...good, email }))).status, 400);
  }
  assert.equal(calls.length, 0);
});

test("scripts: the hidden field, no timer or an impossible time are dropped without a word", async () => {
  for (const change of [{ extra: "x" }, { open_ms: undefined }, { open_ms: 10 }, { open_ms: "9000" }]) {
    assert.equal((await call(post({ ...good, ...change }))).status, 200);
  }
  assert.equal(calls.length, 0);
});

test("a browser that fills the email in by itself is quick, and is kept", async () => {
  await call(post({ ...good, open_ms: 1200 }));
  assert.equal(calls.length, 1);
});

test("other sites and scripts are refused", async () => {
  assert.equal((await call(post(good, { origin: "https://evil.example" }))).status, 403);
  assert.equal((await call(post(good, { "sec-fetch-site": "cross-site" }))).status, 403);
  assert.equal((await call(post(good, { origin: "" }))).status, 403);
  assert.equal((await call(post(good, { origin: "null", "sec-fetch-site": "same-origin" }))).status, 200);
  assert.equal((await call(post(good, { "content-type": "text/plain" }))).status, 415);
  assert.equal((await call(post("x", {}, "GET"))).status, 405);
  assert.equal((await call(post("not json"))).status, 400);
  assert.equal((await call(post({ ...good, page: "x".repeat(LIMITS.body) }))).status, 413);
});

test("a failed save says so, and never logs the email or the secret", async () => {
  answer = () => new Response("no", { status: 500 });
  assert.equal((await call(post(good))).status, 502);
  answer = () => {
    throw new Error("down");
  };
  assert.equal((await call(post(good))).status, 502);
  assert.equal((await call(post(good), {})).status, 503);
  assert.equal(logged.length, 3);
  assert.doesNotMatch(logged.join(" "), /maya|shh/);
});

test("the founders page: the email as typed, then the name, phone and agreement", async () => {
  const founders = { ...good, page: "founders", news: false };
  await call(post({ ...founders, agreed: false }));
  assert.deepEqual(calls[0].body.signup.founder, { name: "", phone: "", agreed: false });
  await call(post({ ...founders, name: ` Maya ${"x".repeat(200)}`, phone: " 050-0000000 ", agreed: true }));
  const { founder } = calls[1].body.signup;
  assert.equal(founder.name.length, LIMITS.name);
  assert.deepEqual([founder.phone, founder.agreed], ["050-0000000", true]);
  // Only a real tick is a yes, and other pages never send these.
  await call(post({ ...founders, agreed: "true", name: 7 }));
  assert.deepEqual(calls[2].body.signup.founder, { name: "", phone: "", agreed: false });
  await call(post({ ...good, name: "Maya", agreed: true }));
  assert.equal("founder" in calls[3].body.signup, false);
});

const publicDir = new URL("../public/", import.meta.url);
const box = readFileSync(new URL("start-box.js", publicDir), "utf8");
const shared = new URL("../../../packages/shared/src/", import.meta.url);
const copy = (lang) => JSON.parse(readFileSync(new URL(`i18n/copy-${lang}.json`, shared), "utf8")).signup_lead;
const signupPages = readFileSync(new URL("signupLead.ts", shared), "utf8").match(/SIGNUP_PAGES[^=]*= \[([^\]]+)\]/)[1];

test("the tick's words are the ones kept as their yes (signup_lead.news_consent)", () => {
  assert.ok(box.includes(`tick: { en: '${copy("en").news_consent}', he: '${copy("he").news_consent}' }`));
});

test("every page with hero buttons has the box, and HQ knows the page by name", () => {
  const pages = readdirSync(publicDir).filter((f) => f.endsWith(".html"));
  const withButtons = pages.filter((f) => readFileSync(new URL(f, publicDir), "utf8").includes('class="hero-cta"'));
  assert.equal(withButtons.length, 19);
  for (const f of pages) {
    const has = readFileSync(new URL(f, publicDir), "utf8").includes('<script src="/start-box.js" defer></script>');
    assert.equal(has, withButtons.includes(f), f);
    if (!has) continue;
    const key = f === "index.html" ? "home" : f.replace(".html", "");
    assert.ok(signupPages.includes(`'${key}'`), `${key} is in SIGNUP_PAGES`);
    for (const lang of ["en", "he"]) assert.ok(copy(lang).page[key], `${key} has a name in ${lang}`);
  }
});

test("the box and the server take the same emails", () => {
  const re = (s) => s.match(/EMAIL_RE = (\/.+\/);/)[1];
  assert.equal(re(box), re(readFileSync(new URL("../functions/api/start.js", import.meta.url), "utf8")));
});

test("the email is saved before and whatever happens to the sign-up page's security check", async () => {
  // The box posts first and only then opens the sign-up page; nothing on the way asks for a check.
  assert.equal((await call(post(good))).status, 200);
  assert.equal(calls.length, 1);
  assert.doesNotMatch(JSON.stringify(calls[0].body), /captcha|turnstile|check/i);
  for (const file of ["../functions/api/start.js", "../public/start-box.js", "../../../supabase/functions/crm-lead-ingest/index.ts", "../../../supabase/functions/_shared/platform-hq-leads.ts"]) {
    assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), "utf8"), /captcha|turnstile/i, file);
  }
});

test("the founders page: HQ knows it by name, the ticks start empty, and its words are the ones kept as their yes", () => {
  const html = readFileSync(new URL("founders.html", publicDir), "utf8");
  const script = readFileSync(new URL("founders.js", publicDir), "utf8");
  assert.ok(signupPages.includes("'founders'"));
  for (const lang of ["en", "he"]) {
    assert.ok(copy(lang).page.founders);
    assert.ok(html.includes(`data-${lang}="${copy(lang).founder.news_consent}"`), lang);
  }
  assert.doesNotMatch(html, /\bchecked\b/);
  assert.match(html, /id="f-agree"[^>]* required/);
  const re = (s) => s.match(/EMAIL_RE = (\/.+\/);/)[1];
  assert.equal(re(script), re(box));
});
