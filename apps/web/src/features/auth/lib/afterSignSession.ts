import type { Session } from '@supabase/supabase-js';
import { localStore } from '@/lib/browserStorage';

/**
 * The sign-in made right after signing a contract (#1317 follow-up, owner 31 Dec 2026).
 *
 * The server gives this sign-in no renewal key, so it ends when its access token does (about an
 * hour). The browser library needs some refresh token to hold a session, so it is given this
 * marker instead: renewing with it is refused, and the library signs out once the access token
 * has run out. The client's own emailed link gives the normal sign-in.
 *
 * In this sign-in the app offers no "Set a password" and no change of login email: those would
 * outlast it. This is the screen only; the server does not refuse them (accepted risk, decided
 * 31 Dec 2026: refusing them would need an Auth hook that runs on every sign-in).
 *
 * How long it lasts is the project's access-token lifetime (Supabase Auth > Sessions, "Access
 * token expiry"; Supabase's default is 3600 s, which local uses), not a value kept here.
 */
export const AFTER_SIGN_REFRESH_TOKEN = 'after-sign-no-renewal';

const ENDED_NOTE_KEY = 'opalswift.afterSignAccess';
/** The library renews (and so signs out) a little before the access token's own end. */
const END_MARGIN_SECONDS = 120;

export function isAfterSignSession(session: Pick<Session, 'refresh_token'> | null | undefined): boolean {
  return session?.refresh_token === AFTER_SIGN_REFRESH_TOKEN;
}

/** When the access token ends (its exp, in seconds), or null if it can't be read. */
export function accessTokenEnd(accessToken: string): number | null {
  try {
    const part = accessToken.split('.')[1] ?? '';
    const payload = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: unknown };
    return typeof payload.exp === 'number' ? payload.exp : null;
  } catch {
    return null;
  }
}

/** Remembered (with its end) so the sign-in page can say why it shows, once the access has ended. */
export function rememberAfterSignAccess(accessToken: string): void {
  const end = accessTokenEnd(accessToken);
  if (end !== null) localStore.setItem(ENDED_NOTE_KEY, String(end));
}

export function forgetAfterSignAccess(): void {
  localStore.removeItem(ENDED_NOTE_KEY);
}

function rememberedEnd(): number | null {
  const value = Number(localStore.getItem(ENDED_NOTE_KEY));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Keeps the note true (useAuthSession, on every sign-in change): a normal sign-in forgets it,
 * and so does a sign-out before the access had run out (signed out by hand, not ended).
 */
export function settleAfterSignNote(
  event: string,
  session: Pick<Session, 'refresh_token'> | null,
  nowSeconds = Date.now() / 1000,
): void {
  const end = rememberedEnd();
  if (end === null) return;
  if (session && !isAfterSignSession(session)) forgetAfterSignAccess();
  else if (event === 'SIGNED_OUT' && nowSeconds < end - END_MARGIN_SECONDS) forgetAfterSignAccess();
}

/** True once for the sign-in page when an after-sign access has really ended; then forgotten. */
export function takeAfterSignEndedNote(nowSeconds = Date.now() / 1000): boolean {
  const end = rememberedEnd();
  if (end === null) return false;
  if (nowSeconds < end - END_MARGIN_SECONDS) return false;
  forgetAfterSignAccess();
  return true;
}
