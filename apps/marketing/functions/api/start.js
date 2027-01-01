// Cloudflare Pages Function: POST /api/start
// The email box beside "Try it free" (public/start-box.js) posts JSON here:
// { email, news, language, page, extra, open_ms }. We file it in OpalSwift HQ's Leads through
// crm-lead-ingest (`signup`), which keeps one lead per person and records the tick for news.
// The page opens sign-up whatever we answer, so nothing here can hold a visitor up.
//
// Spam: requests from another site, the hidden field (`extra`) and a missing or far too quick
// timer are answered { ok: true } and dropped. A browser that fills the email in by itself is
// quick too, so the timer only stops what no person can do. crm-lead-ingest runs the shared
// spam check, skips the OpalSwift team's own addresses and stops a flood.
//
// The founders page (public/founders.js) posts here too, with page "founders": once as soon as the
// email is typed, and again with `name`, `phone` and `agreed: true` when its button is pressed.
//
// Settings: HQ_LEAD_INGEST_URL and CRM_INGEST_SECRET, the same two as functions/api/contact.js.
// Docs: docs/deployment/MARKETING-SITE.md#the-email-box

export const LIMITS = { body: 4 * 1024, email: 254, name: 100, phone: 40 };
export const MIN_OPEN_MS = 800;
const TIMEOUT_MS = 8000;
const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
const typed = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const fail = (status, error) => json(status, { ok: false, error });

/**
 * Sent by a page of this site: the browser says so itself (Sec-Fetch-Site), or its Origin is
 * ours. Both are set by the browser and can't be set by another site; neither means a script.
 */
export function fromOurSite(request) {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  try {
    return new URL(request.headers.get("origin") || "").host === new URL(request.url).host;
  } catch {
    return false;
  }
}

export async function handleStart({ request, env }) {
  if (!fromOurSite(request)) return fail(403, "Forbidden");
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) {
    return fail(415, "Send JSON");
  }
  let body;
  try {
    const raw = await request.text();
    if (raw.length > LIMITS.body) return fail(413, "Too large");
    body = JSON.parse(raw);
  } catch {
    return fail(400, "Could not read the request");
  }
  if (!body || typeof body !== "object") return fail(400, "Could not read the request");

  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!email || email.length > LIMITS.email || !EMAIL_RE.test(email)) return fail(400, "Invalid email address");
  if (body.extra) return json(200, { ok: true });
  if (typeof body.open_ms !== "number" || body.open_ms < MIN_OPEN_MS) return json(200, { ok: true });

  const url = (env.HQ_LEAD_INGEST_URL || "").trim();
  const secret = env.CRM_INGEST_SECRET || "";
  if (!url || !secret) {
    console.error("start: HQ_LEAD_INGEST_URL or CRM_INGEST_SECRET is not set");
    return fail(503, "Not configured");
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({
        signup: {
          email,
          page: typeof body.page === "string" ? body.page.slice(0, 60) : "",
          language: body.language === "he" ? "he" : "en",
          news: body.news === true,
          ip: request.headers.get("cf-connecting-ip"),
          userAgent: request.headers.get("user-agent")?.slice(0, 512) ?? null,
          ...(body.page === "founders"
            ? { founder: { name: typed(body.name, LIMITS.name), phone: typed(body.phone, LIMITS.phone), agreed: body.agreed === true } }
            : {}),
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return json(200, { ok: true });
    // Status only: never the email or the secret.
    console.error(`start: HQ lead not filed, crm-lead-ingest answered ${res.status}`);
  } catch {
    console.error("start: HQ lead not filed, could not reach crm-lead-ingest");
  }
  return fail(502, "Could not save");
}

// One entry point, so the method check doesn't depend on route ordering.
export function onRequest(context) {
  if (context.request.method !== "POST") {
    const res = fail(405, "Method not allowed");
    res.headers.set("allow", "POST");
    return res;
  }
  return handleStart(context);
}
