// Cloudflare Pages Function: POST /api/agent/<key>
// A studio's private, read-only Finance link for its own AI assistant (ChatGPT, Claude or
// Grok connect to it as a remote MCP server). Each request is passed on to the `owed` Edge
// Function (supabase/functions/owed/agent.ts) with the key in X-Agent-Key; only that function
// checks the key, reads the figures and answers. Rules: packages/shared/src/agentLink.ts.
//
// No secret is kept here. Only POST is served: the server answers each message as plain JSON,
// so it opens no event stream (GET answers 405, as the MCP spec allows).
//
// Settings (Cloudflare → Workers & Pages → opalswift-il → Settings → Variables and Secrets):
//   AGENT_FUNCTION_URL  optional, the owed function's agent address; default: the live one below.
// Docs: docs/deployment/MARKETING-SITE.md#the-ai-assistant-link

export const DEFAULT_AGENT_URL = "https://oogxajjanbyqhljxcmql.supabase.co/functions/v1/owed/agent";
export const MAX_BODY = 64 * 1024;
const TIMEOUT_MS = 25000;
const KEY_RE = /^osk_[0-9a-f]{48}$/;

function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

export async function handleAgentLink({ request, env, params }) {
  if (request.method !== "POST") return json(405, { error: "Method not allowed" }, { allow: "POST" });
  const key = String(params?.key ?? "");
  if (!KEY_RE.test(key)) return json(404, { error: "Not found" });

  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY) return json(413, { error: "Request too large" });
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_BODY) return json(413, { error: "Request too large" });

  const url = (env?.AGENT_FUNCTION_URL || "").trim() || DEFAULT_AGENT_URL;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-key": key },
      body: raw,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 202) return new Response(null, { status: 202 });
    return new Response(await res.text(), {
      status: res.status,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  } catch {
    return json(502, { error: "Could not reach OpalSwift. Try again in a minute." });
  }
}

export const onRequest = handleAgentLink;
