import { localStore } from '@/lib/browserStorage';
import { normaliseSignupFrom } from '@shared/selfServeSignup';

/*
 * Kept apart from wizardFields.ts: the sign-up page's first load reads this, and the wizard's
 * field list would make every first visit download much more.
 */
const SIGNUP_FROM_KEY = 'opalswift.signup_from';

/**
 * Keep the sign-up link's ?from= tag through the email confirmation, which drops the query.
 * Unlike the field preset, this is not used up when the wizard opens: the studio is created
 * later, and the tag is sent then.
 */
export function rememberSignupFrom(search: string): void {
  const value = normaliseSignupFrom(new URLSearchParams(search).get('from'));
  if (!value) return;
  try {
    localStore.setItem(SIGNUP_FROM_KEY, value);
  } catch {
    // Storage blocked: the tag still travels if it is on this page or in the account metadata.
  }
}

/** The page's own ?from=, else the one remembered at sign-up. Does not clear the remembered tag. */
export function signupFromTag(search: string): string | null {
  const fromPage = normaliseSignupFrom(new URLSearchParams(search).get('from'));
  if (fromPage) return fromPage;
  try {
    return normaliseSignupFrom(localStore.getItem(SIGNUP_FROM_KEY));
  } catch {
    return null;
  }
}

/** Drop the remembered tag after the studio is created, so a later sign-up on this browser starts clean. */
export function clearSignupFrom(): void {
  try {
    localStore.removeItem(SIGNUP_FROM_KEY);
  } catch {
    // Nothing to clear.
  }
}
