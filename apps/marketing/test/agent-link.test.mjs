// Unit tests for functions/api/agent/[key].js, the AI assistant link's address.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { onRequest, DEFAULT_AGENT_URL } from "../functions/api/agent/[key].js";

const KEY = "osk_" + "a1".repeat(24);
const realFetch = globalThis.fetch;
let calls;
let answer;

beforeEach(() => {
  calls = [];
  answer = () => new Response('{"jsonrpc":"2.0","id":1,"result":{}}', { status: 200 });
  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: new TextDecoder().decode(init.body) });
    return answer();
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const post = (body, key = KEY) => ({
  request: new Request(`https://opalswift.com/api/agent/${key}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }),
  env: {},
  params: { key },
});

test("passes the message on with the key in a header, unchanged", async () => {
  const res = await onRequest(post({ jsonrpc: "2.0", id: 1, method: "ping" }));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, DEFAULT_AGENT_URL);
  assert.equal(calls[0].headers["x-agent-key"], KEY);
  assert.deepEqual(JSON.parse(calls[0].body), { jsonrpc: "2.0", id: 1, method: "ping" });
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("a key of the wrong shape is not found, nothing forwarded", async () => {
  const res = await onRequest(post({ jsonrpc: "2.0", id: 1, method: "ping" }, "not-a-key"));
  assert.equal(res.status, 404);
  assert.equal(calls.length, 0);
});

test("GET is refused (no event stream), nothing forwarded", async () => {
  const res = await onRequest({ request: new Request(`https://opalswift.com/api/agent/${KEY}`), env: {}, params: { key: KEY } });
  assert.equal(res.status, 405);
  assert.equal(calls.length, 0);
});

test("a notification's 202 comes back with no body", async () => {
  answer = () => new Response(null, { status: 202 });
  const res = await onRequest(post({ jsonrpc: "2.0", method: "notifications/initialized" }));
  assert.equal(res.status, 202);
  assert.equal(await res.text(), "");
});

test("the server's own refusal is passed back", async () => {
  answer = () => new Response('{"error":"Unauthorized"}', { status: 401 });
  const res = await onRequest(post({ jsonrpc: "2.0", id: 1, method: "initialize" }));
  assert.equal(res.status, 401);
});

test("AGENT_FUNCTION_URL replaces the live address (dev)", async () => {
  const ctx = post({ jsonrpc: "2.0", id: 1, method: "ping" });
  ctx.env = { AGENT_FUNCTION_URL: "https://dev.example.test/functions/v1/owed/agent" };
  await onRequest(ctx);
  assert.equal(calls[0].url, "https://dev.example.test/functions/v1/owed/agent");
});
