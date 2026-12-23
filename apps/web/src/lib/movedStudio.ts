import { supabase } from './supabase';
import { tenantOrigin } from './tenantUrl';
import { chooseDevStudio, isDevPickerActive } from './devStudioPicker';

/**
 * A studio that changed its web address keeps the old one forwarding (owner, 23 Dec 2026):
 * an old link, poster or QR code opens the same page on the new address. Returns the studio's
 * current subdomain for an old one, or null.
 */
export async function movedSubdomain(subdomain: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('current_subdomain_for', { p_subdomain: subdomain });
  if (error || typeof data !== 'string' || !data || data === subdomain) return null;
  return data;
}

/** The same page on the studio's new address. */
export function movedStudioUrl(newSubdomain: string, location: Pick<Location, 'pathname' | 'search' | 'hash'>): string {
  return `${tenantOrigin(newSubdomain)}${location.pathname}${location.search}${location.hash}`;
}

/** Sends the browser to the new address (on the dev website: picks the studio again). */
export function goToMovedStudio(newSubdomain: string): void {
  if (isDevPickerActive()) {
    chooseDevStudio(newSubdomain, window.location.pathname);
    return;
  }
  window.location.replace(movedStudioUrl(newSubdomain, window.location));
}
