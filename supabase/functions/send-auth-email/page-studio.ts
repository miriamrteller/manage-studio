/**
 * Which studio's page asked for a sign-in email.
 *
 * Every login belongs to one studio, but the address someone types on a studio's sign-in
 * page may belong to a login at a different studio. Supabase then sends that login's
 * sign-in email, and without this check it went out with the OTHER studio's name and link
 * (26 Dec 2026: Creative Ballet's page sent "Sign in to <another studio>"). Studios are
 * entirely separate, so a studio's page may only ever send its own studio's sign-in email.
 *
 * The page is known from redirect_to, which the web app always sets to
 * <page origin>/auth/callback (lib/authRedirect.ts).
 */

import { SELF_SERVE_PATH } from "../_shared/email-dist/selfServeSignup.js";

/** Hostnames under the root that never name a studio. Same list as resolveTenantSubdomain.ts. */
const RESERVED_SUBDOMAINS = new Set([
  "www",
  "app",
  "api",
  "admin",
  "auth",
  "mail",
  "static",
  "assets",
  "cdn",
]);

/** What the sign-in page's address says about its studio. */
export type PageHost =
  /** The platform host, the marketing site, dev or an address we can't read: no studio. */
  | { kind: "none" }
  /** <subdomain>.<root> */
  | { kind: "subdomain"; subdomain: string }
  /** A studio's own domain, e.g. app.creativeballetacademy.com. */
  | { kind: "custom_domain"; host: string };

export function pageHostFromRedirect(redirectTo: string | null | undefined, rootDomain: string): PageHost {
  const root = rootDomain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  let host: string;
  try {
    host = new URL(String(redirectTo ?? "").trim()).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return { kind: "none" };
  }
  if (!host || !root) return { kind: "none" };
  if (root.startsWith("localhost") || root.startsWith("127.0.0.1")) return { kind: "none" };
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host === "localhost") return { kind: "none" };
  if (host === root || host === `www.${root}`) return { kind: "none" };
  if (host.endsWith(`.${root}`)) {
    const label = host.slice(0, -(root.length + 1));
    if (!label || label.includes(".") || RESERVED_SUBDOMAINS.has(label)) return { kind: "none" };
    return { kind: "subdomain", subdomain: label };
  }
  return { kind: "custom_domain", host };
}

/** Sign-in emails someone asks for on a sign-in page (code/link, Forgot password). */
const PAGE_REQUESTED_ACTIONS = new Set(["magiclink", "recovery"]);

export function isPageSignInAction(action: string): boolean {
  return PAGE_REQUESTED_ACTIONS.has(action);
}

/**
 * True when this email must NOT be the login's own sign-in email: it was asked for on a
 * studio's page (pageStudioId) and the login belongs to a different studio (loginStudioId).
 * The platform owner's login has no studio ("") and keeps its OpalSwift email, which names
 * no studio.
 */
export function isOtherStudioSignIn(input: {
  action: string;
  pageStudioId: string | null;
  loginStudioId: string;
}): boolean {
  if (!isPageSignInAction(input.action)) return false;
  if (!input.pageStudioId) return false;
  if (!input.loginStudioId) return false;
  return input.pageStudioId !== input.loginStudioId;
}

/**
 * True when someone asked, on the "create your studio" page, for a studio with an email
 * that already has a login at a studio (as an owner, teacher or client). Until each studio
 * has its own logins, that login can't also own a new studio. Its own sign-in email would
 * name its studio, so the person gets a neutral OpalSwift note instead, naming no studio.
 */
export function isSignupWithStudioLogin(input: {
  action: string;
  redirectTo: string | null | undefined;
  loginStudioId: string;
}): boolean {
  if (input.action !== "magiclink" && input.action !== "signup") return false;
  if (!input.loginStudioId) return false;
  try {
    return new URL(String(input.redirectTo ?? "").trim()).pathname.replace(/\/+$/, "") === SELF_SERVE_PATH;
  } catch {
    return false;
  }
}

/** True when the sign-in page was OpalSwift's own app host (app.<root>), not a studio's. */
export function isPlatformAppPage(redirectTo: string | null | undefined, rootDomain: string): boolean {
  const root = rootDomain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!root || root.startsWith("localhost") || root.startsWith("127.0.0.1")) return false;
  try {
    const host = new URL(String(redirectTo ?? "").trim()).hostname.toLowerCase().replace(/\.$/, "");
    return host === `app.${root}`;
  } catch {
    return false;
  }
}

/**
 * app.opalswift.com is the door for studio owners. When a studio's client or teacher asks
 * for a sign-in email there, the email opens their own studio's address instead (its own
 * domain when it has one), with no code to type on app.opalswift.com. The page shows the
 * same "check your email" either way, so it never shows whose login an email is.
 * Owners and the platform owner (no studio) keep the normal email.
 */
export function sendsToOwnStudio(input: {
  action: string;
  redirectTo: string | null | undefined;
  rootDomain: string;
  loginStudioId: string;
  isStudioOwner: boolean;
}): boolean {
  if (!isPageSignInAction(input.action)) return false;
  if (!input.loginStudioId || input.isStudioOwner) return false;
  return isPlatformAppPage(input.redirectTo, input.rootDomain);
}

/** redirect_to moved to the studio's own address: same path and query, the studio's origin. */
export function redirectOnStudio(redirectTo: string, studioBaseUrl: string): string {
  const from = new URL(redirectTo);
  const to = new URL(studioBaseUrl);
  to.pathname = from.pathname;
  to.search = from.search;
  return to.toString();
}
