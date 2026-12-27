import { isDevSite } from '@/lib/devStudioPicker';
import { prepareClientLogin } from '@/features/auth/lib/clientSignIn';
import { SEPARATE_STUDIO_LOGINS_LIVE, normaliseLoginEmail, signupLoginKey } from '@shared/studioLogin';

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

/**
 * The Auth email that signs `email` in at the studio `subdomain`.
 *
 * Switch off (live): exactly as before separate logins. The email is returned unchanged, and the
 * code and link ways (`makeBookedClientLogin`) still make a booked client's login first, as
 * they always did. Password and forgot password make no server call.
 *
 * Switch on (dev): the server answers with the studio's rule (studioSignInAuthEmail): its key
 * at a studio made with separate logins, else the plain email. The answer depends only on the
 * studio, never on whether the email has a login there or anywhere.
 */
export async function studioSignInEmail(
  subdomain: string | null | undefined,
  email: string,
  { makeBookedClientLogin = false }: { makeBookedClientLogin?: boolean } = {},
): Promise<string> {
  if (!separateStudioLoginsOn()) {
    if (subdomain && makeBookedClientLogin) await prepareClientLogin(subdomain, email);
    return email;
  }
  const plain = normaliseLoginEmail(email);
  if (!subdomain) return plain;
  const authEmail = await prepareClientLogin(subdomain, plain);
  return authEmail ?? plain;
}

/**
 * The Auth email a new owner signs up under (no studio yet). Switch on (dev): the sign-up key,
 * so a client login with the same email at any other studio never gets in the way and is never
 * named; when the studio is made, the login takes the plain email if no other login has it,
 * else the new studio's own key (create_self_serve_studio). Switch off (live): the plain email,
 * as before.
 */
export async function signupAuthEmail(email: string): Promise<string> {
  const plain = normaliseLoginEmail(email);
  return separateStudioLoginsOn() ? signupLoginKey(plain) : plain;
}
