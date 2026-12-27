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
  const authEmail = await prepareClientLogin(subdomain, plain);
  return separateStudioLoginsOn() && authEmail ? authEmail : plain;
}

/** The Auth email a new owner signs up under (no studio yet). */
export async function signupAuthEmail(email: string): Promise<string> {
  const plain = normaliseLoginEmail(email);
  return separateStudioLoginsOn() ? signupLoginKey(plain) : plain;
}

