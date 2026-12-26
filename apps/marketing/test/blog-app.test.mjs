// Unit tests for functions/api/blog.js, the blog-writing app's receiving address.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { onRequest, DEFAULT_INGEST_URL } from "../functions/api/blog.js";

const URL_ = "https://opalswift.com/api/blog";
const realFetch = globalThis.fetch;
let calls;
let answer;

beforeEach(() => {
  calls = [];
  answer = () => new Response('{"ok":true,"id":"1","url":"https://opalswift.com/blog/x"}', { status: 200 });
  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: init.body });
    return answer(JSON.parse(typeof init.body === "string" ? init.body : new TextDecoder().decode(init.body)));
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const assets = (live = []) => ({
  fetch: async (u) => new Response("", { status: live.includes(new URL(u).pathname) ? 200 : 404 }),
});
const post = (body, headers = { "x-zippy-secret": "s3cret" }) =>
  new Request(URL_, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("passes the request and the secret header on, unchanged", async () => {
  const res = await onRequest({ request: post({ slug: "new-post", title: "T" }), env: { ASSETS: assets() } });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, DEFAULT_INGEST_URL);
  assert.equal(calls[0].headers["x-zippy-secret"], "s3cret");
  assert.deepEqual(JSON.parse(new TextDecoder().decode(calls[0].body)), { slug: "new-post", title: "T" });
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("no secret header: 401, nothing forwarded", async () => {
  const res = await onRequest({ request: post({ ping: true }, {}), env: {} });
  assert.equal(res.status, 401);
  assert.equal(calls.length, 0);
});

test("only POST", async () => {
  const res = await onRequest({ request: new Request(URL_), env: {} });
  assert.equal(res.status, 405);
});

test("a post may not take a live file article's address (409), once the secret is proven", async () => {
  const res = await onRequest({ request: post({ slug: "why-i-built-opalswift", title: "T" }), env: { ASSETS: assets(["/blog/why-i-built-opalswift"]) } });
  assert.equal(res.status, 409);
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0].body), { ping: true });
});

test("a wrong secret learns nothing about which addresses exist", async () => {
  answer = () => new Response('{"ok":false}', { status: 401 });
  const res = await onRequest({ request: post({ slug: "why-i-built-opalswift", title: "T" }), env: { ASSETS: assets(["/blog/why-i-built-opalswift"]) } });
  assert.equal(res.status, 401);
});

test("delete and settings are never blocked by our own articles", async () => {
  const env = { ASSETS: assets(["/blog/why-i-built-opalswift"]) };
  await onRequest({ request: post({ action: "delete", slug: "why-i-built-opalswift" }), env });
  assert.deepEqual(JSON.parse(new TextDecoder().decode(calls[0].body)).action, "delete");
});

test("too large: 413", async () => {
  const req = new Request(URL_, { method: "POST", headers: { "x-zippy-secret": "s", "content-length": String(17 * 1024 * 1024) }, body: "{}" });
  const res = await onRequest({ request: req, env: {} });
  assert.equal(res.status, 413);
});

test("the store can't be reached: 502", async () => {
  globalThis.fetch = async () => { throw new Error("down"); };
  const res = await onRequest({ request: post({ ping: true }), env: {} });
  assert.equal(res.status, 502);
});

test("an HQ_LEAD_INGEST_URL setting is used when present", async () => {
  await onRequest({ request: post({ ping: true }), env: { HQ_LEAD_INGEST_URL: "https://dev.example/functions/v1/crm-lead-ingest" } });
  assert.equal(calls[0].url, "https://dev.example/functions/v1/crm-lead-ingest");
});
