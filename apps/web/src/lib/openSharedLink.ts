import { isPlatformAppHost } from '@/lib/resolveTenantSubdomain';
import { sharedLinkHome } from '@/lib/sharedSignupLink';

/**
 * A shared sign-up link leaves for the website before anything else runs: no form flashes up, and
 * ?lang= is still in the address (the language set-up takes it out). main.tsx imports this first.
 * Only a page being opened gets here; moving around inside the app never does.
 */
export function openSharedLink(): boolean {
  if (!isPlatformAppHost()) return false;
  const { pathname, search, hash } = window.location;
  const home = sharedLinkHome({ pathname, search, hash, referrer: document.referrer });
  if (home) window.location.replace(home);
  return home !== null;
}

export const leavingForWebsite = openSharedLink();
