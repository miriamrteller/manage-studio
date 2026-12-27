/**
 * Automatic sign-out after a period without activity, for every signed-in user
 * (super admin, studio admins, parents) on every host. The Supabase project is on
 * the Free plan, which has no server-side inactivity timeout, so the web app enforces it.
 *
 * This is the ONE place to change the length. The login notice reads it too.
 */
export const INACTIVITY_LIMIT_MINUTES = 6 * 60; // 6 hours (owner, 2 Dec 2026; was 60 minutes)

export const INACTIVITY_LIMIT_MS = INACTIVITY_LIMIT_MINUTES * 60 * 1000;

/** How often (at most) activity is written to storage; keeps scrolling and mouse moves cheap. */
export const ACTIVITY_THROTTLE_MS = 15_000;

/** While a save is in flight the sign-out waits, but never longer than this in total. */
export const MAX_SIGN_OUT_DEFERRAL_MS = 5 * 60 * 1000;

/** Query string on /login that makes it show the "signed out after inactivity" notice. */
export const INACTIVITY_LOGIN_REASON = 'inactivity';

export const INACTIVITY_LOGIN_PATH = `/login?reason=${INACTIVITY_LOGIN_REASON}`;

/**
 * Pages that only work for someone signed in (the studio's admin and teacher pages, the
 * platform pages, the client's own page and a shoot's photos). After an automatic sign-out
 * only these move to the sign-in page. Every other page stays where it is, signed out: a
 * link from an email (the gallery button /shop/<token>, "Go to my page" /signin, a pay or
 * quote link, a sign-in link at /auth/...) carries its own way in, and sending it to the
 * sign-in page threw that away (gallery email bug, 24 Dec 2026).
 */
export function pageNeedsSignIn(pathname: string): boolean {
  return /^\/(admin|teach|platform|dashboard|photos)(\/|$)/.test(pathname);
}

let enabled = true;

/**
 * The demo build has no real sign-in, so its entry point (demo/main.tsx) turns the automatic
 * sign-out off before rendering. Everything else keeps it on.
 */
export function setInactivitySignOutEnabled(value: boolean): void {
  enabled = value;
}

export function isInactivitySignOutEnabled(): boolean {
  return enabled;
}
