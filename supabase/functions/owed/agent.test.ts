import { assert, assertEquals } from "jsr:@std/assert@1";
import { handleAgent, isAgentRequest } from "./agent.ts";

/**
 * The AI assistant link (owner yes, 28 Dec 2026) must only ever read. These tests run the MCP
 * answers that need no figures, with a stand-in database that knows one switched-on key.
 */

const KEY = "osk_" + "0f".repeat(24);

// deno-lint-ignore no-explicit-any
function fakeService(known = true): any {
  const chain = {
    select: () => chain,
    eq: () => chain,
    is: () => chain,
    maybeSingle: () => Promise.resolve({ data: known ? { id: "link" } : null, error: null }),
  };
  return {
    from: (table: string) => {
      if (table !== "agent_links") throw new Error(`unexpected read of ${table}`);
      return chain;
    },
    rpc: () => Promise.resolve({ data: [], error: null }),
  };
}

const call = (body: unknown, key = KEY, method = "POST") =>
  new Request("https://example.test/functions/v1/owed/agent", {
    method,
    headers: { "content-type": "application/json", "x-agent-key": key },
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });

Deno.test("agent link: requests with the key header or the /agent path go to the agent", () => {
  assert(isAgentRequest(call({})));
  assert(isAgentRequest(new Request("https://example.test/functions/v1/owed/agent", { method: "POST" })));
  assert(!isAgentRequest(new Request("https://example.test/functions/v1/owed", { method: "POST" })));
});

Deno.test("agent link: a key of the wrong shape or an unknown key is refused", async () => {
  assertEquals((await handleAgent(call({ jsonrpc: "2.0", id: 1, method: "ping" }, "nope"), fakeService())).status, 401);
  assertEquals((await handleAgent(call({ jsonrpc: "2.0", id: 1, method: "ping" }), fakeService(false))).status, 401);
});

Deno.test("agent link: only POST", async () => {
  assertEquals((await handleAgent(call(null, KEY, "GET"), fakeService())).status, 405);
});

Deno.test("agent link: initialize answers with our protocol version and tools only", async () => {
  const res = await handleAgent(call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }), fakeService());
  const body = await res.json();
  assertEquals(body.result.protocolVersion, "2025-03-26");
  assertEquals(Object.keys(body.result.capabilities), ["tools"]);
});

Deno.test("agent link: every tool is marked read-only and none can write", async () => {
  const res = await handleAgent(call({ jsonrpc: "2.0", id: 2, method: "tools/list" }), fakeService());
  const { result } = await res.json();
  assertEquals(result.tools.map((t: { name: string }) => t.name), ["money_summary", "owed_to_you", "payments", "expenses", "to_do", "vat_summary"]);
  for (const tool of result.tools) {
    assertEquals(tool.annotations.readOnlyHint, true, tool.name);
    assertEquals(tool.annotations.destructiveHint, false, tool.name);
    assert(!/create|update|delete|send|refund|charge|record|mark/i.test(tool.name), tool.name);
  }
});

Deno.test("agent link: notifications get 202 and no body; unknown tools and methods are errors", async () => {
  assertEquals((await handleAgent(call({ jsonrpc: "2.0", method: "notifications/initialized" }), fakeService())).status, 202);
  const unknownTool = await (await handleAgent(call({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "refund" } }), fakeService())).json();
  assertEquals(unknownTool.error.code, -32602);
  const unknownMethod = await (await handleAgent(call({ jsonrpc: "2.0", id: 4, method: "resources/list" }), fakeService())).json();
  assertEquals(unknownMethod.error.code, -32601);
});

Deno.test("agent link: a link switched off between messages is refused at the tool call", async () => {
  // use_agent_link finds nothing (switched off): the tool answers with an error, reads nothing.
  const res = await handleAgent(call({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "money_summary" } }), fakeService());
  const body = await res.json();
  assertEquals(body.error.code, -32001);
});
