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

/** What the page sends: the same fields it would give signInWithOtp. */
export interface SignInCodeRequest {
  email: string;
  /** The studio address the page is on (null on app.<root>). */
  subdomain: string | null;
  redirectTo: string;
  language: string | null;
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
  return { email, subdomain, redirectTo, language };
}

async function tenantForRequest(service: MinimalClient, req: SignInCodeRequest): Promise<string | null> {
  if (req.subdomain) {
    const { data } = await service.from("tenants").select("id").eq("subdomain", req.subdomain).maybeSingle();
    return ((data as { id?: string } | null)?.id) ?? null;
  }
  // app.<root>: the login's own studio, so the limit has a studio to count against.
  const { data } = await service.from("user_profiles").select("tenant_id").ilike("email", req.email.replace(/[\\%_]/g, (c) => `\\${c}`));
  const rows = (data ?? []) as Array<{ tenant_id: string | null }>;
  return rows.length === 1 ? rows[0].tenant_id : null;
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
    req.subdomain ? { ok: false, code: "rate_limited", status: 429, message } : { ok: true };
  const byEmail = await checkAndIncrementAttempt(service, tenantId, `nocheck:${req.email}`, "email");
  if (!byEmail.allowed) return limited(byEmail.message);
  if (ip) {
    const byIp = await checkAndIncrementAttempt(service, tenantId, `nocheck-ip:${normaliseContactPoint(ip)}`, "email");
    if (!byIp.allowed) return limited(byIp.message);
  }

  const data: Record<string, string> = req.subdomain
    ? { subdomain: req.subdomain }
    : { language: req.language ?? "en" };
  const { error } = await service.auth.signInWithOtp({
    email: req.email,
    options: { shouldCreateUser: false, emailRedirectTo: req.redirectTo, data },
  });
  if (error) {
    // A missing login gets the same answer as a sent email.
    if (/signups not allowed|user not found/i.test(error.message)) return { ok: true };
    return { ok: false, code: "send_failed", message: error.message, status: error.status };
  }
  return { ok: true };
}

/** The caller's address as Supabase's edge passes it. */
export function callerIp(req: Request): string | null {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("cf-connecting-ip") || null;
}
