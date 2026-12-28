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

async function keyFor(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `s-${hex.slice(0, STUDIO_LOGIN_KEY_HEX_LENGTH)}@${STUDIO_LOGIN_KEY_DOMAIN}`;
}

/** The Auth email of the login of `email` at the studio `tenantId`. Same everywhere it runs (browser, Deno). */
export function studioLoginKey(tenantId: string, email: string): Promise<string> {
  return keyFor(studioLoginKeyInput(tenantId, email));
}

/** What is hashed for a new owner who has no studio yet: "signup:<email>". */
export function signupLoginKeyInput(email: string): string {
  return `signup:${normaliseLoginEmail(email)}`;
}

/**
 * The Auth email of a new owner while they create their studio (no studio id yet). When the
 * studio is made, create_self_serve_studio moves the login to studioLoginKey(studio, email).
 * So signing up never meets the same email's logins at other studios.
 */
export function signupLoginKey(email: string): Promise<string> {
  return keyFor(signupLoginKeyInput(email));
}

/**
 * Where a key-form login keeps its real email in user_metadata (set when it is made; the SQL
 * functions read raw_user_meta_data.login_email). Not "email": Supabase Auth copies the login's
 * identity, whose email is the key, into user_metadata.email when the email is confirmed.
 */
export const REAL_EMAIL_METADATA_KEY = 'login_email';

/**
 * The real email of a signed-in login, for showing and prefilling. A key-form login carries
 * its real email in user_metadata[REAL_EMAIL_METADATA_KEY]. Anything the server trusts reads
 * user_profiles.email instead.
 */
export function realLoginEmail(user: { email?: string | null; user_metadata?: Record<string, unknown> | null } | null | undefined): string {
  if (!user) return '';
  const auth = String(user.email ?? '').trim();
  if (!isStudioLoginKey(auth)) return auth;
  const meta = user.user_metadata?.[REAL_EMAIL_METADATA_KEY];
  return typeof meta === 'string' ? normaliseLoginEmail(meta) : '';
}

/**
 * The one switch for separate logins on the live site. Until it is true, separate logins
 * work on the dev site only: the web app checks isDevSite(), Edge Functions check their own
 * project (separateStudioLoginsOnServer), never anything a request carries.
 */
export const SEPARATE_STUDIO_LOGINS_LIVE = false;

/**
 * Sign-up under the private sign-up key on the live site too, once the dev check has passed for a
 * brand new email and for an email that is a client at another studio. A new owner keeps a plain
 * login when the email is free; only an email already in use gets the studio's key, and only
 * then does the studio have separate logins (tenants.separate_logins). Every existing studio and
 * login is unchanged: moving them waits for SEPARATE_STUDIO_LOGINS_LIVE.
 */
export const SEPARATE_STUDIO_SIGNUP_LIVE = false;

/** The dev Supabase project (the live one is never this). */
export const DEV_SUPABASE_PROJECT_REF = 'acmujrhavgbamdilzuew';

/** Edge Functions: whether separate logins are on for the project at `supabaseUrl` (SUPABASE_URL). */
export function separateStudioLoginsOnServer(supabaseUrl: string | null | undefined): boolean {
  if (SEPARATE_STUDIO_LOGINS_LIVE) return true;
  try {
    return new URL(String(supabaseUrl ?? '')).hostname === `${DEV_SUPABASE_PROJECT_REF}.supabase.co`;
  } catch {
    return false;
  }
}

/** Edge Functions: whether a new owner may sign up under the sign-up key on this project. */
export function separateStudioSignupOnServer(supabaseUrl: string | null | undefined): boolean {
  return SEPARATE_STUDIO_SIGNUP_LIVE || separateStudioLoginsOnServer(supabaseUrl);
}

/**
 * The Auth email a studio's sign-in uses for `email`. It depends only on the studio (does it
 * use separate logins?) and never on whether the email already has a login anywhere, so the
 * answer tells nobody whether an email is a client.
 */
export async function studioSignInAuthEmail(
  studio: { id: string; separateLogins: boolean },
  email: string,
): Promise<string> {
  const plain = normaliseLoginEmail(email);
  return studio.separateLogins ? studioLoginKey(studio.id, plain) : plain;
}
