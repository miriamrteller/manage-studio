import { isDevSite } from '@/lib/devStudioPicker';
import { askForOwnStudioLink, prepareClientLogin } from '@/features/auth/lib/clientSignIn';
import {
  SEPARATE_STUDIO_LOGINS_LIVE,
  SEPARATE_STUDIO_SIGNUP_LIVE,
  isStudioLoginKey,
  normaliseLoginEmail,
  signupLoginKey,
} from '@shared/studioLogin';

/**
 * Separate logins for every studio (owner, 26 Dec 2026; docs/plans/SEPARATE-STUDIO-LOGINS.md).
 * The one place the web app decides which Auth email a sign-in uses. Every sign-in (code,
 * link, password, forgot password, the server-sent code behind filters) goes through here.
 *
 * On while it is tested on the dev website only. On live it turns on with
 * SEPARATE_STUDIO_LOGINS_LIVE (packages/shared/src/studioLogin.ts) once dev testing has passed.
 */

export function separateStudioLoginsOn(): boolean {
  return SEPARATE_STUDIO_LOGINS_LIVE || isDevSite();
}

/** New owners sign up under the sign-up key (live since 28 Dec 2026; always on dev). */
export function separateStudioSignupOn(): boolean {
  return SEPARATE_STUDIO_SIGNUP_LIVE || separateStudioLoginsOn();
}

/**
 * The Auth email that signs `email` in at the studio `subdomain`.
 *
 * Switch off (live): the code and link ways (`makeBookedClientLogin`) still make a booked
 * client's login first, as they always did. Every way asks the server for the studio's rule;
 * only a studio made with separate logins (a self-serve sign-up since 28 Dec 2026) answers with
 * its key. Every other studio answers nothing, and the email is used exactly as typed, as before.
 *
 * Switch on (dev): the server answers with the studio's rule (studioSignInAuthEmail): its key
 * at a studio made with separate logins, else the plain email. The answer depends only on the
 * studio, never on whether the email has a login there or anywhere.
 */
export async function studioSignInEmail(
  subdomain: string | null | undefined,
  email: string,
  {
    makeBookedClientLogin = false,
    askOwnStudio = true,
  }: {
    makeBookedClientLogin?: boolean;
    /** app.<root>: also ask for the own-studio email now (password asks only after it fails). */
    askOwnStudio?: boolean;
  } = {},
): Promise<string> {
  if (!separateStudioLoginsOn()) {
    if (!subdomain) {
      // app.<root>: a studio-key login can't sign in here; its owner gets their studio's link.
      if (askOwnStudio) askForOwnStudioLinkOnAppAddress(email);
      return email;
    }
    if (!separateStudioSignupOn()) {
      if (makeBookedClientLogin) await prepareClientLogin(subdomain, email);
      return email;
    }
    const authEmail = await prepareClientLogin(subdomain, email, { makeLogin: makeBookedClientLogin });
    return authEmail && isStudioLoginKey(authEmail) ? authEmail : email;
  }
  const plain = normaliseLoginEmail(email);
  if (!subdomain) return plain;
  const authEmail = await prepareClientLogin(subdomain, plain);
  return authEmail ?? plain;
}

/**
 * app.<root> (no studio address): a studio-key login can't sign in here, so its owner is emailed
 * a link that opens their own studio. Never shows whether the email is known.
 */
export function askForOwnStudioLinkOnAppAddress(email: string): void {
  if (separateStudioSignupOn()) askForOwnStudioLink(normaliseLoginEmail(email));
}

/**
 * The Auth email a new owner signs up under (no studio yet). Switch on (dev): the sign-up key,
 * so a client login with the same email at any other studio never gets in the way and is never
 * named; when the studio is made, the login takes the plain email if no other login has it,
 * else the new studio's own key (create_self_serve_studio). On live too since 28 Dec 2026
 * (SEPARATE_STUDIO_SIGNUP_LIVE).
 */
export async function signupAuthEmail(email: string): Promise<string> {
  const plain = normaliseLoginEmail(email);
  return separateStudioSignupOn() ? signupLoginKey(plain) : plain;
}
