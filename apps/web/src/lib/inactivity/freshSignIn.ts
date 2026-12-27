import { recordActivity } from './activityStore';

type AuthEvents = {
  onAuthStateChange: (
    callback: (event: string, session: { user: { id: string } } | null) => void,
  ) => unknown;
};

/**
 * A new sign-in starts the inactivity clock again. Without this, someone who used this
 * browser hours ago and then signed in with an emailed link (the gallery button, "Go to my
 * page", a sign-in email) kept the old time, and could be signed out again minutes later
 * and sent to the sign-in page (gallery email bug, 24 Dec 2026).
 *
 * Only a sign-in by someone new counts: the browser signed out before, or another person
 * (a studio admin opening a client's link). The same person's session coming back when a
 * tab is shown again is not activity, so it never keeps anyone signed in.
 */
export function startFreshSignInClock(auth: AuthEvents, now: () => number = Date.now): void {
  let userId: string | null | undefined; // undefined until the first event says who is here
  auth.onAuthStateChange((event, session) => {
    const next = session?.user.id ?? null;
    if (event === 'SIGNED_IN' && userId !== undefined && next !== null && next !== userId) {
      recordActivity(now());
    }
    userId = next;
  });
}
