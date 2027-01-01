/**
 * Client logins: every booked client gets a login at their studio, made for them, so
 * they can sign in without a password (owner, 11 Nov 2026: "every booked client needs to
 * automatically get an account and sign in").
 *
 * - ensureClientLogin: finds or makes the client's login at this studio (as signing in by
 *   email at the studio would) and links it to their client record and family account.
 *   No email is sent. It never makes or touches a staff, admin, platform-owner or
 *   other-studio login.
 * - newClientSignInLink / openClientSignInLink: a sign-in link valid for 3 days, for the
 *   booking confirmation email. Only sha256(token) is stored, in client_sign_in_links,
 *   and the token rides in the URL fragment, which browsers never send to a server.
 * - clientHasBooking: whether an email is a booked client (or the payer of one) at a
 *   studio, so the login page can make their login before sending the sign-in email.
 * - clientWasImported: whether the studio added this email from a spreadsheet (client
 *   import, 13 Nov 2026). Imported clients sign in the same way as booked ones.
 *
 * Callers on a booking or payment path must treat every failure here as "no login yet":
 * nothing here may stand in the way of booking or paying.
 */
import { REAL_EMAIL_METADATA_KEY, studioLoginKey, studioSignInAuthEmail } from "./email-dist/studioLogin.js";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { inviteTokenHash, newInviteToken } from "./lead-form-invite.ts";
import { signInIsOffFor } from "./no-receipts.ts";

/** Sign-in links in booking emails work for 3 days, like the photo shop link. */
export const SIGN_IN_LINK_DAYS = 3;

/** Roles a client sign-in must never reach. */
export const STAFF_ROLES = ["tenant_admin", "super_admin", "staff"];

export type EnsureClientLoginResult =
  | { ok: true; userId: string; created: boolean }
  | { ok: false; reason: "no_email" | "no_studio" | "not_a_client_login" | "sign_in_off" | "failed" };

export function normaliseEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/** For ilike: match the email literally (no % or _ wildcards). */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

interface ProfileRow {
  id: string;
  tenant_id: string | null;
  role: string[] | null;
}

/**
 * Which existing login (if any) a client sign-in may use. Refuses when the email has a
 * login at another studio (one login, one studio) or a staff/admin/owner login.
 */
export function pickClientProfile(
  rows: ProfileRow[],
  tenantId: string,
): { kind: "none" } | { kind: "existing"; id: string } | { kind: "refused" } {
  if (rows.some((p) => p.tenant_id !== tenantId || (p.role ?? []).some((r) => STAFF_ROLES.includes(r)))) {
    return { kind: "refused" };
  }
  return rows.length === 0 ? { kind: "none" } : { kind: "existing", id: rows[0].id };
}

export async function ensureClientLogin(
  service: SupabaseClient,
  params: { tenantId: string; email: string },
): Promise<EnsureClientLoginResult> {
  const email = normaliseEmail(params.email);
  if (!email || !email.includes("@")) return { ok: false, reason: "no_email" };

  // The studio ticked "No receipts sent, and no sign-in" for this client: no login is made or used.
  try {
    if (await signInIsOffFor(service, { tenantId: params.tenantId, email })) return { ok: false, reason: "sign_in_off" };
  } catch {
    return { ok: false, reason: "failed" };
  }

  const { data: tenant } = await service
    .from("tenants")
    .select("subdomain, separate_logins")
    .eq("id", params.tenantId)
    .maybeSingle();
  const subdomain = (tenant?.subdomain as string | null) ?? null;
  if (!subdomain) return { ok: false, reason: "no_studio" };
  // Separate logins (a studio made with them on): this studio's logins only, each under the
  // studio's own key; the same email's logins at other studios are other logins entirely.
  const separate = tenant?.separate_logins === true;

  let query = service
    .from("user_profiles")
    .select("id, tenant_id, role")
    .ilike("email", escapeLike(email));
  if (separate) query = query.eq("tenant_id", params.tenantId);
  const { data: profiles, error: profileError } = await query;
  if (profileError) return { ok: false, reason: "failed" };

  const pick = pickClientProfile((profiles ?? []) as ProfileRow[], params.tenantId);
  if (pick.kind === "refused") return { ok: false, reason: "not_a_client_login" };

  let userId: string;
  let created = false;
  if (pick.kind === "existing") {
    userId = pick.id;
  } else {
    // The same login signing in by email at the studio would make: handle_new_user
    // gives it this studio and the studio's client role. Confirmed, so no email goes out.
    const { data, error } = await service.auth.admin.createUser({
      email: separate ? await studioLoginKey(params.tenantId, email) : email,
      email_confirm: true,
      user_metadata: separate ? { subdomain, [REAL_EMAIL_METADATA_KEY]: email } : { subdomain },
    });
    if (error || !data?.user?.id) {
      // An auth user with no studio profile (e.g. from the platform host): leave it.
      return { ok: false, reason: "failed" };
    }
    userId = data.user.id;
    created = true;
  }

  await linkClientLogin(service, { tenantId: params.tenantId, email, userId });
  return { ok: true, userId, created };
}

/**
 * Whether a client's login goes on their own record even when they have a billing account:
 * studios without families (family accounts off: photographers, beauticians, any studio that
 * turns it off) and the services / catalog presets. Same rule as link_auth_user_to_person.
 */
export function loginIsClientsOwn(
  tenant: { business_preset?: string | null; family_accounts?: boolean | null } | null | undefined,
): boolean {
  const preset = tenant?.business_preset ?? "programs";
  return preset === "services" || preset === "catalog" || tenant?.family_accounts === false;
}

/**
 * Links the login to the client's own record and to family accounts that carry their
 * email, the same rows signing in would link (link_auth_user_to_person,
 * link_my_guardian_accounts). Never changes an existing link.
 */
async function linkClientLogin(
  service: SupabaseClient,
  params: { tenantId: string; email: string; userId: string },
): Promise<void> {
  const { data: people } = await service
    .from("people")
    .select("id, account_id")
    .eq("tenant_id", params.tenantId)
    .ilike("email", escapeLike(params.email));
  const rows = (people ?? []) as Array<{ id: string; account_id: string | null }>;
  if (rows.length === 0) return;

  const { data: tenant } = await service
    .from("tenants")
    .select("business_preset, family_accounts")
    .eq("id", params.tenantId)
    .maybeSingle();
  const linkPersonDirectly = loginIsClientsOwn(tenant);

  const personIds = rows.filter((p) => !p.account_id || linkPersonDirectly).map((p) => p.id);
  if (personIds.length > 0) {
    await service
      .from("people")
      .update({ user_profile_id: params.userId, updated_at: new Date().toISOString() })
      .eq("tenant_id", params.tenantId)
      .in("id", personIds)
      .is("user_profile_id", null);
  }

  await service
    .from("account_members")
    .update({ user_profile_id: params.userId })
    .eq("tenant_id", params.tenantId)
    .in("person_id", rows.map((p) => p.id))
    .in("role", ["account_holder", "member"])
    .is("user_profile_id", null);
}

/**
 * Whether this email is a booked client at the studio: their own record has a booking or
 * enrolment, or they hold the family account of someone who does.
 */
export async function clientHasBooking(
  service: SupabaseClient,
  params: { tenantId: string; email: string },
): Promise<boolean> {
  const email = normaliseEmail(params.email);
  if (!email) return false;

  const { data: people } = await service
    .from("people")
    .select("id, account_id")
    .eq("tenant_id", params.tenantId)
    .ilike("email", escapeLike(email));
  const rows = (people ?? []) as Array<{ id: string; account_id: string | null }>;
  if (rows.length === 0) return false;

  const personIds = new Set(rows.map((p) => p.id));
  const accountIds = rows.map((p) => p.account_id).filter((id): id is string => !!id);
  if (accountIds.length > 0) {
    const { data: holders } = await service
      .from("account_members")
      .select("account_id")
      .eq("tenant_id", params.tenantId)
      .in("person_id", [...personIds])
      .eq("role", "account_holder");
    const heldAccounts = ((holders ?? []) as Array<{ account_id: string }>).map((h) => h.account_id);
    if (heldAccounts.length > 0) {
      const { data: family } = await service
        .from("people")
        .select("id")
        .eq("tenant_id", params.tenantId)
        .in("account_id", heldAccounts);
      for (const f of (family ?? []) as Array<{ id: string }>) personIds.add(f.id);
    }
  }

  const { data: engagement } = await service
    .from("engagements")
    .select("id")
    .eq("tenant_id", params.tenantId)
    .in("person_id", [...personIds])
    .limit(1)
    .maybeSingle();
  return Boolean(engagement?.id);
}

/**
 * Whether the studio imported this email as a client (Clients → Import from a
 * spreadsheet). Such a client has no booking yet but may sign in like a booked one.
 */
export async function clientWasImported(
  service: SupabaseClient,
  params: { tenantId: string; email: string },
): Promise<boolean> {
  const email = normaliseEmail(params.email);
  if (!email) return false;

  const { data: people } = await service
    .from("people")
    .select("id")
    .eq("tenant_id", params.tenantId)
    .ilike("email", escapeLike(email));
  const ids = ((people ?? []) as Array<{ id: string }>).map((p) => p.id);
  if (ids.length === 0) return false;

  const { data: imported } = await service
    .from("client_import_people")
    .select("person_id")
    .eq("tenant_id", params.tenantId)
    .in("person_id", ids)
    .limit(1)
    .maybeSingle();
  return Boolean(imported?.person_id);
}

/** The app path that opens a sign-in link. The token is in the fragment, never sent to a server. */
export function clientSignInPath(token: string): string {
  return `/signin#t=${encodeURIComponent(token)}`;
}

/** The studio page that opens a sign-in link. The token is in the fragment. */
export function clientSignInUrl(tenantBase: string, token: string): string {
  return `${tenantBase.replace(/\/$/, "")}${clientSignInPath(token)}`;
}

/** A token as the sign-in page sends it: base64url, 32–128 characters, else null. */
export function cleanSignInToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return /^[A-Za-z0-9_-]{32,128}$/.test(t) ? t : null;
}

/**
 * A link that lasts no longer than this opens ONCE (#1317): the one made right after a contract
 * is signed. The 3-day links in booking emails open as often as needed until they run out, as before.
 */
export const ONE_TIME_LINK_MAX_SECONDS = 60 * 60;

/** True when a link's lifetime makes it a one-time link. */
export function isOneTimeLink(createdAt: string, expiresAt: string): boolean {
  const life = (Date.parse(expiresAt) - Date.parse(createdAt)) / 1000;
  return Number.isFinite(life) && life <= ONE_TIME_LINK_MAX_SECONDS;
}

/**
 * A new sign-in link for this login: 3 days, or ttlSeconds (a short one opens once). Returns the
 * raw token (store only its hash).
 */
export async function newClientSignInLink(
  service: SupabaseClient,
  params: { tenantId: string; userId: string; engagementId?: string | null; ttlSeconds?: number },
): Promise<string | null> {
  const token = newInviteToken();
  const ttlMs = (params.ttlSeconds ?? SIGN_IN_LINK_DAYS * 24 * 60 * 60) * 1000;
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + ttlMs).toISOString();
  const { error } = await service.from("client_sign_in_links").insert({
    tenant_id: params.tenantId,
    user_profile_id: params.userId,
    engagement_id: params.engagementId ?? null,
    token_hash: await inviteTokenHash(token),
    created_at: createdAt.toISOString(),
    expires_at: expiresAt,
  });
  return error ? null : token;
}

/**
 * after_sign: the sign-in made right after signing a contract (#1317 follow-up, owner 31 Dec
 * 2026). It carries no renewal key (refresh_token null), so it ends when the access token does,
 * about an hour later; the client's own emailed link gives the normal sign-in.
 */
export type OpenSignInLinkResult =
  | { ok: true; access_token: string; refresh_token: string; after_sign?: false }
  | { ok: true; access_token: string; refresh_token: null; after_sign: true }
  | { ok: false; code: "expired" | "sign_in" };

/**
 * Marks a one-time link used, in one conditional update: true only for the one request that
 * finds it unused. Two at the same time can't both pass.
 */
export async function claimOneTimeLink(
  service: Pick<SupabaseClient, "from">,
  linkId: string,
): Promise<boolean> {
  const { data, error } = await service
    .from("client_sign_in_links")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", linkId)
    .is("last_used_at", null)
    .select("id");
  return !error && Array.isArray(data) && data.length === 1;
}

/** Opens a sign-in link: a normal session for the client's own login at the studio. */
export async function openClientSignInLink(
  service: SupabaseClient,
  token: string,
): Promise<OpenSignInLinkResult> {
  const { data: link } = await service
    .from("client_sign_in_links")
    .select("id, tenant_id, user_profile_id, created_at, expires_at, last_used_at")
    .eq("token_hash", await inviteTokenHash(token))
    .maybeSingle();
  if (!link || new Date(link.expires_at as string).getTime() < Date.now()) {
    return { ok: false, code: "expired" };
  }
  const oneTime = isOneTimeLink(link.created_at as string, link.expires_at as string);
  if (oneTime && link.last_used_at) return { ok: false, code: "expired" };

  // Check again: the login must still be a client login at this studio.
  const { data: profile } = await service
    .from("user_profiles")
    .select("id, tenant_id, role, email")
    .eq("id", link.user_profile_id as string)
    .maybeSingle();
  const row = profile as (ProfileRow & { email: string | null }) | null;
  if (!row?.email || pickClientProfile([row], link.tenant_id as string).kind !== "existing") {
    return { ok: false, code: "sign_in" };
  }

  // Ticked "No receipts sent, and no sign-in" since the link was sent: it no longer opens anything.
  if (await signInIsOffFor(service, { tenantId: link.tenant_id as string, email: row.email }).catch(() => true)) {
    return { ok: false, code: "sign_in" };
  }

  // A one-time link is claimed before any session is made, in one conditional update: of two
  // requests at once, only one finds last_used_at still empty.
  if (oneTime && !(await claimOneTimeLink(service, link.id as string))) return { ok: false, code: "expired" };

  const session = await sessionForStudioLogin(service, { tenantId: link.tenant_id as string, email: row.email });
  if (!session) return { ok: false, code: "sign_in" };

  if (oneTime) return signInLinkSession(session, true);

  await service
    .from("client_sign_in_links")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", link.id);
  return signInLinkSession(session, false);
}

/**
 * What an opened link hands the browser. The after-sign link (oneTime): the renewal key never
 * leaves the server, so nothing can keep that sign-in going once its access token runs out.
 */
export function signInLinkSession(
  session: { access_token: string; refresh_token: string },
  oneTime: boolean,
): Extract<OpenSignInLinkResult, { ok: true }> {
  return oneTime
    ? { ok: true, access_token: session.access_token, refresh_token: null, after_sign: true }
    : { ok: true, access_token: session.access_token, refresh_token: session.refresh_token };
}

/**
 * A normal session for an existing login AT THIS STUDIO, made on the server (magic link,
 * verified here). Refuses (null) unless the login of `email` belongs to `tenantId`: studios
 * are entirely separate, so no studio's link may ever open another studio's login
 * (26 Dec 2026). The only place a server-made session comes from (studio-sessions-guard.test.ts).
 */
export async function sessionForStudioLogin(
  service: SupabaseClient,
  params: { tenantId: string; email: string },
): Promise<{ access_token: string; refresh_token: string } | null> {
  const email = normaliseEmail(params.email);
  if (!email || !params.tenantId) return null;
  // This studio's login for the email (with separate logins, the same email can have a login
  // at other studios too; those are never looked at).
  const { data: profiles } = await service
    .from("user_profiles")
    .select("id, tenant_id")
    .eq("tenant_id", params.tenantId)
    .ilike("email", escapeLike(email));
  const rows = (profiles ?? []) as Array<{ id: string; tenant_id: string | null }>;
  if (rows.length !== 1 || rows[0].tenant_id !== params.tenantId) return null;
  const { data: owner } = await service.auth.admin.getUserById(rows[0].id);
  const authEmail = owner?.user?.email;
  if (!authEmail) return null;

  const { data: generated, error: linkError } = await service.auth.admin.generateLink({
    type: "magiclink",
    email: authEmail,
  });
  if (generated?.user?.id && generated.user.id !== rows[0].id) return null;
  const hashed = generated?.properties?.hashed_token;
  if (linkError || !hashed) return null;

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anonKey) return null;
  // Loaded here, not at the top: payment code (and its Node tests) imports this file.
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.105.3");
  const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: verified, error: verifyError } = await anon.auth.verifyOtp({ token_hash: hashed, type: "email" });
  const session = verified?.session;
  if (verifyError || !session) return null;
  return { access_token: session.access_token, refresh_token: session.refresh_token };
}

/**
 * For booking emails: make sure the client has a login, then a 3-day sign-in link to
 * their page. Null on any failure (the email then goes without the button).
 */
export async function clientSignInUrlFor(
  service: SupabaseClient,
  params: { tenantId: string; email: string; engagementId?: string | null; tenantBase: string },
): Promise<string | null> {
  try {
    const login = await ensureClientLogin(service, params);
    if (!login.ok) return null;
    const token = await newClientSignInLink(service, {
      tenantId: params.tenantId,
      userId: login.userId,
      engagementId: params.engagementId,
    });
    return token ? clientSignInUrl(params.tenantBase, token) : null;
  } catch (err) {
    console.error("[client-login] sign-in link failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Separate logins per studio: what the login page's "prepare" answers about the Auth email.
 * A studio made with separate logins (dev, and self-serve sign-ups on live since 28 Dec 2026):
 * its key for this email. Any other studio: nothing on live, exactly as before; the plain
 * email on dev. The answer depends only on the studio, never on whether the email has a login
 * there or anywhere, so it is the same for a client and a stranger.
 */
export async function prepareAuthEmail(
  serverOn: boolean,
  studio: { id: string; separateLogins: boolean } | null,
  email: string,
): Promise<string | null> {
  if (!studio) return null;
  if (!serverOn && !studio.separateLogins) return null;
  return studioSignInAuthEmail(studio, email);
}
