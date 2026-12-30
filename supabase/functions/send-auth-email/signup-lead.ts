import { languageOf } from "../_shared/email-dist/i18n/languages.js";
import { SELF_SERVE_PATH, SELF_SERVE_SIGNUP_METADATA } from "../_shared/email-dist/selfServeSignup.js";
import { newsConsentInUrl } from "../_shared/email-dist/signupLead.js";
import type { SignupLeadInput } from "../_shared/platform-hq-leads.ts";

/**
 * Someone asked for the sign-up link on app.opalswift.com/create-studio: what goes in HQ's
 * Leads, or null when this email is anything else (a sign-in, a studio's client, an owner who
 * already has a studio). Read here because every sign-up link leaves through this function,
 * with or without the security check.
 */
export function signupLinkLead(input: {
  action: string;
  redirectTo: string | null | undefined;
  /** "" when the login has no studio. */
  loginStudioId: string;
  email: string;
  metadata: Record<string, unknown> | undefined;
}): SignupLeadInput | null {
  if (input.action !== "signup" && input.action !== "magiclink") return null;
  if (input.loginStudioId || input.metadata?.signup !== SELF_SERVE_SIGNUP_METADATA) return null;
  try {
    if (new URL(String(input.redirectTo ?? "")).pathname.replace(/\/+$/, "") !== SELF_SERVE_PATH) return null;
  } catch {
    return null;
  }
  const text = (key: string) => (typeof input.metadata?.[key] === "string" ? (input.metadata[key] as string).trim() : "");
  const news = newsConsentInUrl(input.redirectTo);
  return {
    email: input.email,
    step: "link",
    name: [text("first_name"), text("last_name")].filter(Boolean).join(" ") || null,
    page: "signup",
    language: languageOf(text("language")),
    // Supabase Auth calls us, so the visitor's own address and browser aren't known here.
    consent: news ? { language: news, ip: null, userAgent: null } : null,
  };
}
