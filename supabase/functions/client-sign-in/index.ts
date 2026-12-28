/**
 * client-sign-in: booked clients sign in without a password, and without an account
 * made for them by hand (owner, 11 Nov 2026).
 *
 *   { action: "open", token }   (no sign-in: the token is the credential)
 *     → { ok, access_token, refresh_token } — a normal session for the client's own
 *       login at the studio. The token comes from the "Sign in to your page" button in
 *       a booking or enrolment confirmation email (valid 3 days).
 *   { action: "prepare", subdomain, email }   (the studio login page, before it sends
 *     the sign-in email)
 *     → { ok: true } always. When the email is a booked or imported client at that
 *       studio and has no login yet, the login is made then (no email sent), so the sign-in email that
 *       follows reaches them. Anyone else gets the same answer and nothing happens.
 *
 *   { action: "send_code", email, subdomain, redirect_to, language }   (the login page,
 *     only when Cloudflare's security check can't load on the person's network)
 *     → { ok: true } or { ok: false, code }. Sends the same sign-in email (code + link)
 *     the page would have sent; see _shared/sign-in-code-without-check.ts for the limits.
 *
 * Safety: never a staff, admin, platform-owner or other-studio login (client-login.ts).
 */
import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { separateStudioLoginsOnServer } from "../_shared/email-dist/studioLogin.js";
import {
  cleanSignInToken,
  clientHasBooking,
  clientWasImported,
  ensureClientLogin,
  normaliseEmail,
  openClientSignInLink,
  prepareAuthEmail,
} from "../_shared/client-login.ts";
import {
  callerIp,
  parseSignInCodeRequest,
  safeRedirect,
  sendSignInCodeWithoutCheck,
} from "../_shared/sign-in-code-without-check.ts";
import { sendOwnStudioLinks } from "../_shared/own-studio-link.ts";

Deno.serve(withMonitoring("client-sign-in", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const service = createServiceClient();

  if (body?.action === "open") {
    const token = cleanSignInToken(body.token);
    if (!token) return jsonResponse({ ok: false, code: "expired" }, 400);
    const result = await openClientSignInLink(service, token);
    return jsonResponse(result, result.ok ? 200 : 400);
  }

  if (body?.action === "prepare") {
    const subdomain = typeof body.subdomain === "string" ? body.subdomain.trim().toLowerCase() : "";
    const email = normaliseEmail(body.email);
    let authEmail: string | null = null;
    if (subdomain && email.includes("@") && email.length <= 320) {
      try {
        const { data: tenant } = await service
          .from("tenants")
          .select("id, separate_logins")
          .eq("subdomain", subdomain)
          .maybeSingle();
        const tenantId = (tenant?.id as string | null) ?? null;
        // make_login: false (password, forgot password): the studio's rule only.
        if (
          tenantId &&
          body.make_login !== false &&
          (await clientHasBooking(service, { tenantId, email }) ||
            await clientWasImported(service, { tenantId, email }))
        ) {
          await ensureClientLogin(service, { tenantId, email });
        }
        authEmail = await prepareAuthEmail(
          separateStudioLoginsOnServer(Deno.env.get("SUPABASE_URL")),
          tenantId ? { id: tenantId, separateLogins: tenant?.separate_logins === true } : null,
          email,
        );
      } catch (err) {
        console.error("[client-sign-in] prepare failed:", err instanceof Error ? err.message : err);
      }
    }
    // authEmail (prepareAuthEmail): the Auth email this studio's sign-in uses. It
    // depends only on the studio, so the answer is the same whether or not the email is a client.
    return jsonResponse({ ok: true, ...(authEmail ? { authEmail } : {}) });
  }

  // app.<root> (separate logins): each studio-key login of this email gets an email that opens
  // its own studio. Always the same answer, so the page never shows whether the email is known.
  if (body?.action === "own_studio_link") {
    const email = normaliseEmail(body.email);
    const redirectTo = safeRedirect(body.redirect_to);
    if (email.includes("@") && email.length <= 320 && redirectTo) {
      // Answered at once; the look-up and any email happen afterwards, so the answer and its
      // timing are the same for every email.
      // deno-lint-ignore no-explicit-any
      const work = sendOwnStudioLinks(service as any, email, redirectTo, callerIp(req)).catch((err) =>
        console.error("[client-sign-in] own_studio_link failed:", err instanceof Error ? err.message : err)
      );
      const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
      if (runtime?.waitUntil) runtime.waitUntil(work);
      else await work;
    }
    return jsonResponse({ ok: true });
  }

  if (body?.action === "send_code") {
    const request = parseSignInCodeRequest(body);
    if (!request) return jsonResponse({ ok: false, code: "bad_request" }, 400);
    // deno-lint-ignore no-explicit-any
    const result = await sendSignInCodeWithoutCheck(service as any, request, callerIp(req));
    return jsonResponse(result, result.ok ? 200 : result.code === "rate_limited" ? 429 : 400);
  }

  return jsonResponse({ error: "bad_request" }, 400);
}));
