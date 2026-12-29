/**
 * photo-shop-link: "Send shop link" (beta, feature billing:photo_shop).
 *
 *   { action: "create", engagementId }   (studio admins)
 *     → { url, email, expiresAt } — a link to the studio's /shop/<token> page that signs
 *       the shoot's client straight in for 3 days. The studio sends it (email app,
 *       WhatsApp, copy). Only sha256(token) is stored, in photo_shop_links.
 *   { action: "email", engagementId }   (studio admins)
 *     → the same, and OpalSwift emails the link to the client from the studio
 *       (owner, 13 Nov 2026: one button). { ..., emailed: boolean }
 *   { action: "resend", token }   (no sign-in: the old link, even expired, is the credential)
 *     → { ok: true } — a link that stopped working (day 4 on) sends a FRESH link to the
 *       email on the shoot's client record, never to whoever pressed the button, so a
 *       forwarded email can't be used to get in. At most one new link per shoot every
 *       10 minutes; a press inside that time still answers ok (the last email is on its way).
 *   { action: "open", token }   (no sign-in: the token is the credential)
 *     → { access_token, refresh_token, engagementId } — a normal session for the client's
 *       own login at this studio (made on first use, like signing in by email).
 *
 * Safety: the link only ever signs in the shoot's client, by the email on the client's
 * record. It refuses when that email belongs to a studio admin, a teacher, the platform
 * owner, or a login at another studio. What the client then sees is their own portal,
 * and the photo shop shows watermarked previews only.
 */
import { studioWordsOf } from "../_shared/email-dist/config/studio-words.js";
import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { requireFeature } from "../_shared/feature-gate.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { ensureClientLogin, sessionForStudioLogin } from "../_shared/client-login.ts";
import { sendLoggedAnnouncement } from "../_shared/logged-announcement.ts";
import { TENANT_SENDER_COLUMNS } from "../_shared/notification-from.ts";
import { buildClientShopLinkEmail } from "../_shared/photo-shop/email-copy.ts";
import { ownWordsFor } from "../_shared/email-dist/emailTexts.js";
import { createShopLink, LINK_DAYS, sha256Hex } from "../_shared/photo-shop/shop-link.ts";
import { resolveEmailLanguage } from "../_shared/resolve-email-language.ts";

const FEATURE = "billing:photo_shop";
const RESEND_GAP_MS = 10 * 60 * 1000;
export { LINK_DAYS, sha256Hex };

type Service = ReturnType<typeof createServiceClient>;

/** The shoot's client: tenant, email (normalised) and the studio's subdomain. */
async function shootClient(service: Service, engagementId: string) {
  const { data } = await service
    .from("engagements")
    .select("tenant_id, person_id, people:person_id(email, no_receipts_or_sign_in), tenants:tenant_id(subdomain)")
    .eq("id", engagementId)
    .maybeSingle();
  if (!data) return null;
  // deno-lint-ignore no-explicit-any
  const row = data as any;
  const email = typeof row.people?.email === "string" ? row.people.email.trim().toLowerCase() : "";
  return {
    tenantId: row.tenant_id as string,
    personId: (row.person_id as string | null) ?? null,
    email,
    /** The studio ticked "No receipts sent, and no sign-in": the link can't sign them in, so none is made. */
    signInOff: row.people?.no_receipts_or_sign_in === true,
    subdomain: (row.tenants?.subdomain as string | null) ?? null,
  };
}

Deno.serve(withMonitoring("photo-shop-link", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const service = createServiceClient();

  if (body?.action === "open") {
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!token || token.length > 100) return jsonResponse({ ok: false, code: "expired" }, 400);
    return await openLink(service, token);
  }

  if (body?.action === "resend") {
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!token || token.length > 100) return jsonResponse({ ok: false, code: "expired" }, 400);
    return await resendLink(service, token);
  }

  if (body?.action !== "create" && body?.action !== "email") return jsonResponse({ error: "bad_request" }, 400);
  const emailIt = body.action === "email";
  const engagementId = typeof body.engagementId === "string" ? body.engagementId : "";
  if (!engagementId) return jsonResponse({ error: "bad_request" }, 400);

  const auth = await requireAuthUser(req);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();
  const roles = (profile?.role as string[] | null) ?? [];
  if (!profile?.tenant_id || !roles.includes("tenant_admin")) {
    return jsonResponse({ ok: false, code: "forbidden" }, 403);
  }

  const client = await shootClient(service, engagementId);
  if (!client || client.tenantId !== profile.tenant_id) return jsonResponse({ ok: false, code: "not_found" }, 404);
  try {
    await requireFeature(client.tenantId, FEATURE, service);
  } catch (res) {
    if (res instanceof Response) return jsonResponse({ ok: false, code: "feature_not_available" }, 403);
    throw res;
  }
  if (!client.email) return jsonResponse({ ok: false, code: "no_email" }, 400);
  if (client.signInOff) return jsonResponse({ ok: false, code: "no_sign_in" }, 400);

  const link = await createShopLink(service, { tenantId: client.tenantId, engagementId, createdBy: auth.user.id });
  if (!link) return jsonResponse({ ok: false, code: "failed" }, 500);
  const { url, expiresAt } = link;
  if (!emailIt) return jsonResponse({ ok: true, url, email: client.email, expiresAt });

  // Sent from the studio (its sender), logged; a failed email still returns the link.
  const emailed = await emailShopLink(service, client, engagementId, link);
  return jsonResponse({ ok: true, url, email: client.email, expiresAt, emailed });
}));

type ShootClient = NonNullable<Awaited<ReturnType<typeof shootClient>>>;

/** Emails the link to the shoot's client, from the studio (its sender), logged. */
async function emailShopLink(
  service: Service,
  client: ShootClient,
  engagementId: string,
  link: { url: string; expiresAt: string },
): Promise<boolean> {
  const { url, expiresAt } = link;
  let emailed = false;
  const { data: tenant } = await service
    .from("tenants")
    .select(`id, name, language_default, primary_color, accent_color, email_texts, skin, labels, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", client.tenantId)
    .maybeSingle();
  if (tenant) {
    const t = tenant as Record<string, unknown>;
    // The client's email goes in the client's own language.
    const language = await resolveEmailLanguage(service, {
      tenantId: client.tenantId,
      personId: client.personId,
      email: client.email,
      tenantDefault: t.language_default as string | null,
    });
    const copy = buildClientShopLinkEmail({
      language,
      studioName: t.name as string,
      url,
      days: LINK_DAYS,
      // The studio's own words (owner, 17 Dec 2026).
      words: ownWordsFor(t.email_texts, "shop_link", language),
      studioWords: studioWordsOf(t),
    });
    emailed = await sendLoggedAnnouncement(service, {
      tenant: t,
      tenantId: client.tenantId,
      to: client.email,
      personId: client.personId,
      language,
      key: `photo_shop_link:${engagementId}:${expiresAt}`,
      templateName: "photo_shop_link",
      variables: { engagement_id: engagementId },
      ...copy,
    });
  }
  return emailed;
}

/** Day 4 on: a fresh link to the client's own email address (see "resend" above). */
async function resendLink(service: Service, token: string): Promise<Response> {
  const { data: old } = await service
    .from("photo_shop_links")
    .select("tenant_id, engagement_id")
    .eq("token_hash", await sha256Hex(token))
    .maybeSingle();
  if (!old) return jsonResponse({ ok: false, code: "expired" }, 400);
  const engagementId = old.engagement_id as string;
  const client = await shootClient(service, engagementId);
  if (!client || client.tenantId !== old.tenant_id || !client.email || client.signInOff) {
    return jsonResponse({ ok: false, code: "sign_in" }, 400);
  }
  try {
    await requireFeature(client.tenantId, FEATURE, service);
  } catch (res) {
    if (res instanceof Response) return jsonResponse({ ok: false, code: "sign_in" }, 400);
    throw res;
  }
  // One new link per shoot every 10 minutes, whoever presses: no flood of emails.
  const since = new Date(Date.now() - RESEND_GAP_MS).toISOString();
  const { data: recent } = await service
    .from("photo_shop_links")
    .select("id")
    .eq("engagement_id", engagementId)
    .gte("created_at", since)
    .limit(1);
  if (recent && recent.length > 0) return jsonResponse({ ok: true });

  const link = await createShopLink(service, { tenantId: client.tenantId, engagementId, createdBy: null });
  if (!link) return jsonResponse({ ok: false, code: "failed" }, 500);
  const emailed = await emailShopLink(service, client, engagementId, link);
  return emailed ? jsonResponse({ ok: true }) : jsonResponse({ ok: false, code: "failed" }, 500);
}

async function openLink(service: Service, token: string): Promise<Response> {
  const { data: link } = await service
    .from("photo_shop_links")
    .select("id, tenant_id, engagement_id, expires_at")
    .eq("token_hash", await sha256Hex(token))
    .maybeSingle();
  if (!link || new Date(link.expires_at as string).getTime() < Date.now()) {
    return jsonResponse({ ok: false, code: "expired" }, 400);
  }
  const engagementId = link.engagement_id as string;
  const client = await shootClient(service, engagementId);
  if (!client || client.tenantId !== link.tenant_id || !client.email || !client.subdomain) {
    return jsonResponse({ ok: false, code: "sign_in" }, 400);
  }

  // The client's own login at this studio (made on first visit, linked to their record so
  // the portal finds the shoot). Never a staff login, never another studio's.
  const login = await ensureClientLogin(service, { tenantId: client.tenantId, email: client.email });
  if (!login.ok) return jsonResponse({ ok: false, code: "sign_in" }, 400);
  const session = await sessionForStudioLogin(service, { tenantId: client.tenantId, email: client.email });
  if (!session) return jsonResponse({ ok: false, code: "sign_in" }, 400);

  await service.from("photo_shop_links").update({ last_used_at: new Date().toISOString() }).eq("id", link.id);
  return jsonResponse({
    ok: true,
    ...session,
    engagementId,
  });
}
