/**
 * Pure checks for the public enquiry form (crm-lead-capture). Kept free of
 * Deno/Supabase imports so they are unit-tested directly.
 */

/**
 * Turnstile gate. With no secret configured the form works without a CAPTCHA
 * (honeypot + rate limit still apply); with one, a valid token is required, unless the
 * page says the check couldn't load on the visitor's network (an internet filter blocks
 * Cloudflare; owner rule 24 Dec 2026: everything works behind filters). Then the form
 * still goes through, and the caller adds an extra per-network limit ("no_check").
 */
export type LeadCaptchaOutcome = "passed" | "no_check" | "failed";

export async function leadCaptchaGate(opts: {
  secret: string | null | undefined;
  token: string | null | undefined;
  checkUnavailable?: boolean | null;
  verify: (secret: string, token: string) => Promise<boolean>;
}): Promise<LeadCaptchaOutcome> {
  const secret = opts.secret?.trim();
  if (!secret) return "passed";
  const token = opts.token?.trim();
  if (!token) return opts.checkUnavailable === true ? "no_check" : "failed";
  try {
    return (await opts.verify(secret, token)) ? "passed" : "failed";
  } catch {
    return "failed";
  }
}

/** True/false form of leadCaptchaGate, for callers with no fallback. */
export async function leadCaptchaPasses(opts: {
  secret: string | null | undefined;
  token: string | null | undefined;
  verify: (secret: string, token: string) => Promise<boolean>;
}): Promise<boolean> {
  return (await leadCaptchaGate(opts)) === "passed";
}

/** The extra limit's key for a form sent without the check: per network address. */
export function noCheckLimitKey(ip: string): string {
  return `nocheck-ip:${ip.trim().toLowerCase()}`;
}

export const CAMPAIGN_MAX_LENGTH = 100;

/**
 * Campaign tag from ?campaign= / ?utm_campaign=: trimmed, inner whitespace
 * collapsed, control characters removed, capped. Empty → null. Case kept, so
 * the studio sees exactly what it typed in its link.
 */
export function normaliseCampaign(raw: string | null | undefined): string | null {
  if (!raw) return null;
  // deno-lint-ignore no-control-regex
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return cleaned ? cleaned.slice(0, CAMPAIGN_MAX_LENGTH) : null;
}

/**
 * Email is required on the public enquiry form (owner, 22 Nov 2026), so the
 * studio can always reply. Phone stays optional. Returns the refusal code, or
 * null when the address is fine.
 */
export function leadEmailProblem(raw: string | null | undefined): "email_required" | "email_invalid" | null {
  const email = raw?.trim() ?? "";
  if (!email) return "email_required";
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "email_invalid";
  return null;
}
