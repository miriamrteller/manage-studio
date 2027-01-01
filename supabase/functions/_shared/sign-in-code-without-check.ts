/**
 * A sign-in email (code and link) for someone whose network stops Cloudflare's
 * security check from loading (internet filters, some company networks). Owner rule
 * (24 Dec 2026): everything must work behind internet filters.
 *
 * Supabase Attack Protection refuses a sign-in email sent from the browser without a
 * check token. Supabase Auth skips the check for requests made with admin credentials
 * ("skip captcha validation if authorization header contains an admin role",
 * https://github.com/supabase/auth/blob/master/internal/api/middleware.go, verifyCaptcha),
 * so the server sends the same email the page would have sent. Bot protection here:
 * - never makes a login (shouldCreateUser false): it only reaches an inbox that exists;
 * - 5 sends an hour per email and per network address, then an hour's block
 *   (increment_verification_attempt), failing closed;
 * - the same answer whether or not the email has a login;
 * - Supabase's own per-email wait and hourly email cap still apply.
 * The code or link must still be opened from the inbox, as with any sign-in email.
 */
import { checkAndIncrementAttempt, normaliseContactPoint } from "./rate-limit.ts";
import { PLATFORM_HQ_SUBDOMAIN } from "./email-dist/platformPlan.js";
import { normaliseSignupFrom, SELF_SERVE_SIGNUP_METADATA, SIGNUP_FROM_METADATA } from "./email-dist/selfServeSignup.js";
import {
  REAL_EMAIL_METADATA_KEY,
  isStudioLoginKey,
  separateStudioLoginsOnServer,
  separateStudioSignupOnServer,
  signupLoginKey,
  studioLoginKey,
} from "./email-dist/studioLogin.js";

/**
 * What the email is for, as the page would have asked Supabase:
 * - sign_in: an existing login (never makes one);
 * - client: a studio's client signing up or asking for a new enrolment link (a new
 *   login belongs to that studio, as with the page's own call);
 * - studio: someone starting their own studio on OpalSwift (self-serve; the studio is
 *   only made later, by provision-studio, after the inbox is proved).
 */
export type SignInEmailKind = "sign_in" | "client" | "studio";


/** What the page sends: the same fields it would give signInWithOtp. */
export interface SignInCodeRequest {
  kind: SignInEmailKind;
  email: string;
  firstName: string | null;
  lastName: string | null;
  /** The studio address the page is on (null on app.<root>). */
  subdomain: string | null;
  redirectTo: string;
  language: string | null;
  /**
   * Separate logins per studio: the Auth email the page chose (a studio login key, or the
   * sign-up key on "studio"). Used only after it is checked against `email` (authEmailToUse).
   */
  authEmail?: string | null;
  /** Self-serve sign-up: the ?from= tag, kept on the account through the email link. */
  signupFrom?: string | null;
}

export type SignInCodeResult =
  | { ok: true }
  | { ok: false; code: "bad_request" | "rate_limited" | "send_failed"; message?: string; status?: number };

interface MinimalClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  from(table: string): {
    select(cols: string): {
      eq(col: string, value: string): { maybeSingle(): PromiseLike<{ data: unknown }> };
      ilike(col: string, value: string): PromiseLike<{ data: unknown }>;
    };
  };
  auth: {
    signInWithOtp(args: {
      email: string;
      options: { shouldCreateUser: boolean; emailRedirectTo: string; data: Record<string, string> };
    }): PromiseLike<{ error: { message: string; status?: number; code?: string } | null }>;
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * An https address only. Supabase checks it against its Redirect URLs list (custom
 * studio domains included) and the email only reaches the login's own inbox.
 */
export function safeRedirect(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function parseSignInCodeRequest(body: Record<string, unknown> | null): SignInCodeRequest | null {
  if (!body) return null;
  const email = normaliseContactPoint(typeof body.email === "string" ? body.email : "");
  if (!EMAIL_RE.test(email) || email.length > 320) return null;
  const subdomain = typeof body.subdomain === "string" && /^[a-z0-9-]{1,63}$/.test(body.subdomain.trim().toLowerCase())
    ? body.subdomain.trim().toLowerCase()
    : null;
  const redirectTo = safeRedirect(body.redirect_to);
  if (!redirectTo) return null;
  const language = typeof body.language === "string" && /^[a-z]{2}$/.test(body.language) ? body.language : null;
  const kind: SignInEmailKind = body.kind === "client" || body.kind === "studio" ? body.kind : "sign_in";
  if (kind === "client" && !subdomain) return null;
  const name = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 100) : null);
  const authEmail = typeof body.auth_email === "string" && isStudioLoginKey(body.auth_email) ? body.auth_email.trim().toLowerCase() : null;
  const signupFrom = kind === "studio" ? normaliseSignupFrom(typeof body.signup_from === "string" ? body.signup_from : null) : null;
  return {
    kind,
    email,
    subdomain,
    redirectTo,
    language,
    firstName: name(body.first_name),
    lastName: name(body.last_name),
    authEmail,
    ...(signupFrom ? { signupFrom } : {}),
  };
}

async function tenantForRequest(service: MinimalClient, req: SignInCodeRequest): Promise<string | null> {
  // Starting a studio: counted against OpalSwift's own studio (HQ).
  const subdomain = req.kind === "studio" ? PLATFORM_HQ_SUBDOMAIN : req.subdomain;
  if (subdomain) {
    const { data } = await service.from("tenants").select("id").eq("subdomain", subdomain).maybeSingle();
    return ((data as { id?: string } | null)?.id) ?? null;
  }
  // app.<root>: the login's own studio, so the limit has a studio to count against.
  const { data } = await service.from("user_profiles").select("tenant_id").ilike("email", req.email.replace(/[\\%_]/g, (c) => `\\${c}`));
  const rows = (data ?? []) as Array<{ tenant_id: string | null }>;
  return rows.length === 1 ? rows[0].tenant_id : null;
}

/**
 * The Auth email to send under: the page's key when it is the right key for this email and
 * keys are in use there, else the plain email.
 *  - Starting a studio: the sign-up key, when sign-up uses it on this project (signupOn).
 *  - At a studio: that studio's own key, when the studio has separate logins (studioSeparate)
 *    or separate logins are on for the whole project (serverOn, dev).
 */
export async function authEmailToUse(
  req: SignInCodeRequest,
  tenantId: string | null,
  {
    serverOn = separateStudioLoginsOnServer(Deno.env.get("SUPABASE_URL")),
    signupOn = separateStudioSignupOnServer(Deno.env.get("SUPABASE_URL")),
    studioSeparate = false,
  }: { serverOn?: boolean; signupOn?: boolean; studioSeparate?: boolean } = {},
): Promise<string> {
  if (!req.authEmail) return req.email;
  if (req.kind === "studio") {
    return signupOn && req.authEmail === (await signupLoginKey(req.email)) ? req.authEmail : req.email;
  }
  if (!(serverOn || studioSeparate)) return req.email;
  if (req.subdomain && tenantId && req.authEmail === (await studioLoginKey(tenantId, req.email))) return req.authEmail;
  return req.email;
}

/** Whether the studio `tenantId` has separate logins (read only when the page sent a key). */
async function studioHasSeparateLogins(service: MinimalClient, tenantId: string): Promise<boolean> {
  const { data } = await service.from("tenants").select("separate_logins").eq("id", tenantId).maybeSingle();
  return (data as { separate_logins?: boolean } | null)?.separate_logins === true;
}

export async function sendSignInCodeWithoutCheck(
  service: MinimalClient,
  req: SignInCodeRequest,
  ip: string | null,
): Promise<SignInCodeResult> {
  const tenantId = await tenantForRequest(service, req);
  // No studio here (or no login on app.<root>): the same answer as a sent email.
  if (!tenantId) return { ok: true };

  // On a studio address every email is counted alike. On app.<root> only logins are
  // counted, so a limit there is answered like a sent email (it must not say "this
  // email has a login"): nothing is sent.
  const limited = (message?: string): SignInCodeResult =>
    req.subdomain || req.kind !== "sign_in" ? { ok: false, code: "rate_limited", status: 429, message } : { ok: true };
  const byEmail = await checkAndIncrementAttempt(service, tenantId, `nocheck:${req.email}`, "email");
  if (!byEmail.allowed) return limited(byEmail.message);
  if (ip) {
    const byIp = await checkAndIncrementAttempt(service, tenantId, `nocheck-ip:${normaliseContactPoint(ip)}`, "email");
    if (!byIp.allowed) return limited(byIp.message);
  }

  const studioId = req.kind === "studio" ? null : tenantId;
  const studioSeparate = req.authEmail && studioId ? await studioHasSeparateLogins(service, studioId) : false;
  const authEmail = await authEmailToUse(req, studioId, { studioSeparate });
  const { error } = await service.auth.signInWithOtp({
    email: authEmail,
    options: {
      shouldCreateUser: req.kind !== "sign_in",
      emailRedirectTo: req.redirectTo,
      // A key-form login carries its real email (handle_new_user, send-auth-email).
      data: { ...emailData(req), ...(authEmail !== req.email ? { [REAL_EMAIL_METADATA_KEY]: req.email } : {}) },
    },
  });
  if (error) {
    // A missing login gets the same answer as a sent email.
    if (/signups not allowed|user not found/i.test(error.message)) return { ok: true };
    return { ok: false, code: "send_failed", message: error.message, status: error.status };
  }
  return { ok: true };
}

/** The same user metadata the page's own call sends. */
export function emailData(req: SignInCodeRequest): Record<string, string> {
  const names: Record<string, string> = {};
  if (req.firstName) names.first_name = req.firstName;
  if (req.lastName) names.last_name = req.lastName;
  if (req.kind === "studio") {
    return {
      signup: SELF_SERVE_SIGNUP_METADATA,
      ...names,
      language: req.language ?? "en",
      ...(req.signupFrom ? { [SIGNUP_FROM_METADATA]: req.signupFrom } : {}),
    };
  }
  if (req.kind === "client") return { subdomain: req.subdomain ?? "", ...names };
  return req.subdomain ? { subdomain: req.subdomain } : { language: req.language ?? "en" };
}

/** The caller's address as Supabase's edge passes it. */
export function callerIp(req: Request): string | null {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("cf-connecting-ip") || null;
}
