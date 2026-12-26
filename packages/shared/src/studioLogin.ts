/**
 * Every studio's logins are entirely separate (owner, 26 Dec 2026). The same email can be a
 * client, teacher or owner at any number of studios, and each is its own login with its own
 * sign-in, password and session. Nothing is shared between studios.
 *
 * Supabase Auth allows each email address once per project, so a studio login is stored in
 * Auth under a private key made from the studio and the email (studioLoginKey). The real
 * email lives on the login's profile (user_profiles.email), and every email is delivered there
 * by send-auth-email. Each login still belongs to exactly one studio, so row security
 * (get_my_tenant_id) is unchanged.
 *
 * The same rule is in SQL: private.studio_login_key() (studio-login-key.test.ts keeps the two equal).
 * Plan: docs/plans/SEPARATE-STUDIO-LOGINS.md
 */

/** The domain of every studio login key. Never receives mail: send-auth-email delivers to the real email. */
export const STUDIO_LOGIN_KEY_DOMAIN = 'login.opalswift.com';

/** "s-" + this many hex characters of the hash, then @STUDIO_LOGIN_KEY_DOMAIN. */
export const STUDIO_LOGIN_KEY_HEX_LENGTH = 48;

const KEY_PATTERN = new RegExp(`^s-[0-9a-f]{${STUDIO_LOGIN_KEY_HEX_LENGTH}}@${STUDIO_LOGIN_KEY_DOMAIN.replace(/\./g, '\\.')}$`);

/** The email as a login compares it: trimmed, lower case. */
export function normaliseLoginEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** What is hashed: "<studio id>:<email>", both lower case. */
export function studioLoginKeyInput(tenantId: string, email: string): string {
  return `${tenantId.trim().toLowerCase()}:${normaliseLoginEmail(email)}`;
}

/** True when an Auth email is a studio login key rather than a real address. */
export function isStudioLoginKey(authEmail: string | null | undefined): boolean {
  return KEY_PATTERN.test(String(authEmail ?? '').trim().toLowerCase());
}

/** The Auth email of the login of `email` at the studio `tenantId`. Same everywhere it runs (browser, Deno). */
export async function studioLoginKey(tenantId: string, email: string): Promise<string> {
  const bytes = new TextEncoder().encode(studioLoginKeyInput(tenantId, email));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `s-${hex.slice(0, STUDIO_LOGIN_KEY_HEX_LENGTH)}@${STUDIO_LOGIN_KEY_DOMAIN}`;
}
