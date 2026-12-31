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
 * outlast it. This is the screen only; the server does not refuse them.
 */
export const AFTER_SIGN_REFRESH_TOKEN = 'after-sign-no-renewal';

const ENDED_NOTE_KEY = 'opalswift.afterSignAccess';

export function isAfterSignSession(session: Pick<Session, 'refresh_token'> | null | undefined): boolean {
  return session?.refresh_token === AFTER_SIGN_REFRESH_TOKEN;
}

/** Remembered so the sign-in page can say why it shows, once the access has ended. */
export function rememberAfterSignAccess(): void {
  localStore.setItem(ENDED_NOTE_KEY, '1');
}

export function forgetAfterSignAccess(): void {
  localStore.removeItem(ENDED_NOTE_KEY);
}

/** True once for the sign-in page after an after-sign access; then forgotten. */
export function takeAfterSignEndedNote(): boolean {
  const had = localStore.getItem(ENDED_NOTE_KEY) === '1';
  if (had) forgetAfterSignAccess();
  return had;
}
