/** Sign-up metadata marking an account that is creating its own studio. */
export declare const SELF_SERVE_SIGNUP_METADATA = "self_serve_studio";
/** The page where someone creates their own studio (on the platform host). */
export declare const SELF_SERVE_PATH = "/create-studio";
/** user_metadata key that keeps the sign-up link's ?from= tag through the email confirmation. */
export declare const SIGNUP_FROM_METADATA = "signup_from";
/**
 * The ?from= (or ?field=) value on a sign-up link: lower-case letters, digits and hyphens,
 * at most 40 characters. Anything else is dropped, so a crafted link cannot store markup
 * or a long string. Empty or missing → null. Sign-up itself never depends on this.
 */
export declare function normaliseSignupFrom(raw: string | null | undefined): string | null;
//# sourceMappingURL=selfServeSignup.d.ts.map