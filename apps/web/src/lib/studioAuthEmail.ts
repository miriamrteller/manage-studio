import { isDevSite } from '@/lib/devStudioPicker';
import { prepareClientLogin } from '@/features/auth/lib/clientSignIn';
import { normaliseLoginEmail, signupLoginKey } from '@shared/studioLogin';

/**
 * Separate logins for every studio (owner, 26 Dec 2026; docs/plans/SEPARATE-STUDIO-LOGINS.md).
 * The one place the web app decides which Auth email a sign-in uses. Every sign-in (code,
 * link, password, forgot password, the server-sent code behind filters) goes through here.
 *
 * On while it is tested on the dev website only. On live it turns on with
 * SEPARATE_STUDIO_LOGINS_LIVE once dev testing has passed.
 */
export const SEPARATE_STUDIO_LOGINS_LIVE = false;

export function separateStudioLoginsOn(): boolean {
  return SEPARATE_STUDIO_LOGINS_LIVE || isDevSite();
}

/**
 * The Auth email that signs `email` in at the studio `subdomain`: the studio's own login key,
 * or the plain email for a login of this studio made before keys (the server knows which,
 * client-sign-in "prepare"; it also makes a booked client's login). Never another studio's.
 * Every studio sign-in (code, link, password, forgot password) uses the one answer.
 */
export async function studioSignInEmail(subdomain: string | null | undefined, email: string): Promise<string> {
  const plain = normaliseLoginEmail(email);
  if (!subdomain) return plain;
  // The server answers: this studio's login's own Auth email when there is one (a key only for
  // a login made under one), or for a new login the key on the dev site and the plain email
  // on live until separate logins are on there.
  const authEmail = await prepareClientLogin(subdomain, plain, undefined, separateStudioLoginsOn());
  return authEmail ?? plain;
}

/**
 * The Auth email a new owner signs up under (no studio yet): always the sign-up key, on live
 * too, so a client login with the same email at any other studio never gets in the way and is
 * never named. When the studio is made, the login takes the plain email if no other login has
 * it, else the new studio's own key (create_self_serve_studio).
 */
export async function signupAuthEmail(email: string): Promise<string> {
  return signupLoginKey(normaliseLoginEmail(email));
}

