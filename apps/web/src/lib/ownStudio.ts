import { supabase } from '@/lib/supabase';
import { endSwitchedOffSession } from '@/lib/signInOff';
import { ownStudioSubdomain, verifySessionBelongsToTenant } from '@/lib/tenantMembership';

export type OwnStudioOutcome = 'here' | 'opening_own_studio' | 'unknown_studio' | 'sign_in_off';

/**
 * One rule for every way of signing in (password, code, emailed link): an account may only
 * use its own studio's address. Signed in on another studio's address, the person is taken to
 * their own studio, signed in, instead of being sent back to this studio's sign-in page
 * again and again (bug 24 Dec 2026: an emailed sign-in link on HQ kept opening the login
 * page for a parent whose login belongs to another studio). Only when their studio cannot be
 * found is the session ended, so the caller can say so politely.
 */
export async function goToOwnStudioIfElsewhere(
  openStudio: (subdomain: string) => Promise<void>,
): Promise<OwnStudioOutcome> {
  const membership = await verifySessionBelongsToTenant();
  if (membership === 'sign_in_off') {
    await endSwitchedOffSession();
    return 'sign_in_off';
  }
  if (membership !== 'wrong_tenant') return 'here';
  const own = await ownStudioSubdomain();
  if (own) {
    // Hands this session to the studio's own address; never signOut here
    // (that would end the very session being handed over).
    await openStudio(own);
    return 'opening_own_studio';
  }
  await supabase.auth.signOut();
  return 'unknown_studio';
}
