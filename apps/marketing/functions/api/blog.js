// Cloudflare Pages Function: POST /api/blog
// The receiving address for the owner's blog-writing app. It passes each
// request on to the crm-lead-ingest Edge Function (supabase/functions/
// crm-lead-ingest/blog.ts), which checks the app's X-Zippy-Secret and saves
// the post, the cover pictures or the site settings.
//
// No secret is kept here: the header is passed through as it came, and only
// the Edge Function decides. Wrong or missing secret: 401 from there.
//
// One check is made here, because only the website knows its own articles: a
// post may not take the address of one of our own (file) articles that is
// already live, so the blog never has two posts at one address.
//
// Settings (Cloudflare → Workers & Pages → opalswift-il → Settings → Variables and Secrets):
//   HQ_LEAD_INGEST_URL  optional, the crm-lead-ingest address (shared with /api/contact);
//                       default: the live project's address below.
// Docs: docs/deployment/MARKETING-SITE.md#the-blog-app-endpoint

export const DEFAULT_INGEST_URL = "https://oogxajjanbyqhljxcmql.supabase.co/functions/v1/crm-lead-ingest";
export const MAX_BODY = 16 * 1024 * 1024;
const TIMEOUT_MS = 25000;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/** True when one of our own file articles already lives at /blog/<slug>. */
export async function isFileArticle(env, request, slug) {
  if (!env.ASSETS || !SLUG_RE.test(slug)) return false;
  try {
    const res = await env.ASSETS.fetch(new URL(`/blog/${slug}`, request.url));
    return res.status === 200;
  } catch {
    return false;
  }
}

export async function handleBlogApp({ request, env }) {
  if (request.method !== "POST") return json(405, { ok: false, error: "Method not allowed" });
  const secret = request.headers.get("x-zippy-secret");
  if (!secret) return json(401, { ok: false, error: "Unauthorized" });

  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY) return json(413, { ok: false, error: "Request too large" });
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_BODY) return json(413, { ok: false, error: "Request too large" });

  // A new or updated post (not ping, delete or settings) may not take one of
  // our own articles' addresses. Only looked at once the secret is there, and
  // the answer says nothing until the Edge Function has checked it.
  let slug = "";
  let isPost = false;
  try {
    const body = JSON.parse(new TextDecoder().decode(raw));
    isPost = body && typeof body === "object" && !body.ping && (!body.action || body.action === "upsert");
    slug = typeof body?.slug === "string" ? body.slug.trim() : "";
  } catch {
    // Not JSON: the Edge Function answers 400 (or 401 first).
  }

  const url = (env.HQ_LEAD_INGEST_URL || "").trim() || DEFAULT_INGEST_URL;
  const forward = (payload) =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-zippy-secret": secret },
      body: payload,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

  try {
    if (isPost && await isFileArticle(env, request, slug)) {
      // Prove the secret first (a ping saves nothing), so a stranger can't
      // use this to find out which addresses exist.
      const ping = await forward(JSON.stringify({ ping: true }));
      if (ping.status === 401) return json(401, { ok: false, error: "Unauthorized" });
      return json(409, { ok: false, error: `/blog/${slug} is already one of OpalSwift's own articles. Use another slug.` });
    }
    const res = await forward(raw);
    return new Response(await res.text(), {
      status: res.status,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  } catch {
    return json(502, { ok: false, error: "Could not reach the blog store. Try again in a minute." });
  }
}

export const onRequest = handleBlogApp;
