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
export declare const STUDIO_LOGIN_KEY_DOMAIN = "login.opalswift.com";
/** "s-" + this many hex characters of the hash, then @STUDIO_LOGIN_KEY_DOMAIN. */
export declare const STUDIO_LOGIN_KEY_HEX_LENGTH = 48;
/** The email as a login compares it: trimmed, lower case. */
export declare function normaliseLoginEmail(email: string): string;
/** What is hashed: "<studio id>:<email>", both lower case. */
export declare function studioLoginKeyInput(tenantId: string, email: string): string;
/** True when an Auth email is a studio login key rather than a real address. */
export declare function isStudioLoginKey(authEmail: string | null | undefined): boolean;
/** The Auth email of the login of `email` at the studio `tenantId`. Same everywhere it runs (browser, Deno). */
export declare function studioLoginKey(tenantId: string, email: string): Promise<string>;
/** What is hashed for a new owner who has no studio yet: "signup:<email>". */
export declare function signupLoginKeyInput(email: string): string;
/**
 * The Auth email of a new owner while they create their studio (no studio id yet). When the
 * studio is made, create_self_serve_studio moves the login to studioLoginKey(studio, email).
 * So signing up never meets the same email's logins at other studios.
 */
export declare function signupLoginKey(email: string): Promise<string>;
/**
 * Where a key-form login keeps its real email in user_metadata (set when it is made; the SQL
 * functions read raw_user_meta_data.login_email). Not "email": Supabase Auth copies the login's
 * identity, whose email is the key, into user_metadata.email when the email is confirmed.
 */
export declare const REAL_EMAIL_METADATA_KEY = "login_email";
/**
 * The real email of a signed-in login, for showing and prefilling. A key-form login carries
 * its real email in user_metadata[REAL_EMAIL_METADATA_KEY]. Anything the server trusts reads
 * user_profiles.email instead.
 */
export declare function realLoginEmail(user: {
    email?: string | null;
    user_metadata?: Record<string, unknown> | null;
} | null | undefined): string;
/**
 * The one switch for separate logins on the live site. Until it is true, separate logins
 * work on the dev site only: the web app checks isDevSite(), Edge Functions check their own
 * project (separateStudioLoginsOnServer), never anything a request carries.
 */
export declare const SEPARATE_STUDIO_LOGINS_LIVE = false;
/**
 * Sign-up under the private sign-up key on the live site too, once the dev check has passed for a
 * brand new email and for an email that is a client at another studio. A new owner keeps a plain
 * login when the email is free; only an email already in use gets the studio's key, and only
 * then does the studio have separate logins (tenants.separate_logins). Every existing studio and
 * login is unchanged: moving them waits for SEPARATE_STUDIO_LOGINS_LIVE.
 */
export declare const SEPARATE_STUDIO_SIGNUP_LIVE = false;
/** The dev Supabase project (the live one is never this). */
export declare const DEV_SUPABASE_PROJECT_REF = "acmujrhavgbamdilzuew";
/** Edge Functions: whether separate logins are on for the project at `supabaseUrl` (SUPABASE_URL). */
export declare function separateStudioLoginsOnServer(supabaseUrl: string | null | undefined): boolean;
/** Edge Functions: whether a new owner may sign up under the sign-up key on this project. */
export declare function separateStudioSignupOnServer(supabaseUrl: string | null | undefined): boolean;
/**
 * The Auth email a studio's sign-in uses for `email`. It depends only on the studio (does it
 * use separate logins?) and never on whether the email already has a login anywhere, so the
 * answer tells nobody whether an email is a client.
 */
export declare function studioSignInAuthEmail(studio: {
    id: string;
    separateLogins: boolean;
}, email: string): Promise<string>;
//# sourceMappingURL=studioLogin.d.ts.map