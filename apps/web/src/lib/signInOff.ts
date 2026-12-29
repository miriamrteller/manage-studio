import { supabase } from '@/lib/supabase';
import { sessionStore } from '@/lib/browserStorage';

/**
 * "No receipts sent, and no sign-in, for this client" (owner, 29 Dec 2026): the studio can switch a client's
 * sign-in off. get_my_profile() then says sign_in_off, and the session ends here, whichever way
 * they came in: a password, an old sign-in link, or a page still signed in from before the tick.
 */
const NOTICE_KEY = 'signInOffNotice';

/** Ends the session of a client whose sign-in the studio switched off, and remembers to say why. */
export async function endSwitchedOffSession(): Promise<void> {
  sessionStore.setItem(NOTICE_KEY, '1');
  await supabase.auth.signOut();
}

/** True while there is a switched-off sign-in the page hasn't explained yet. */
export function signInOffNoticeWaiting(): boolean {
  return sessionStore.getItem(NOTICE_KEY) === '1';
}

/** The notice was shown (or a new sign-in is being tried). */
export function clearSignInOffNotice(): void {
  sessionStore.removeItem(NOTICE_KEY);
}
