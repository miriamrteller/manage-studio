/**
 * OpalSwift's own names under the root domain that are not the app go to the website.
 *
 * The app Worker's route is `*.opalswift.com/*`, so it also catches `www.opalswift.com` and the
 * other reserved names (api, admin, cdn, …). None of them is a studio, and only `app` is the app,
 * so the app used to load there with no studio and showed an empty "Welcome to our studio" page
 * (26 Dec 2026). They now get a permanent redirect to the website at the apex, same path and query.
 *
 * Pure function, no Cloudflare APIs: src/__tests__/apex-redirect-worker.test.ts.
 */
import { RESERVED_SUBDOMAINS } from '../src/lib/reservedSubdomains';

/** Reserved names that the app itself serves (the tenant-less shell: signup, onboarding). */
const APP_SERVED = new Set(['app']);

/** The website address this request should go to instead, or null to serve the app as usual. */
export function apexRedirectUrl(requestUrl: string, rootDomain: string | undefined): string | null {
  const root = (rootDomain ?? '').trim().toLowerCase().replace(/^\.|\.$/g, '');
  if (!root) return null;
  const url = new URL(requestUrl);
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.endsWith(`.${root}`)) return null;
  const sub = host.slice(0, -(root.length + 1));
  if (sub.includes('.') || !RESERVED_SUBDOMAINS.has(sub) || APP_SERVED.has(sub)) return null;
  return `https://${root}${url.pathname}${url.search}${url.hash}`;
}
