import { isSelfServeSignupEnabled, SELF_SERVE_PATH } from '@/features/self-serve/selfServeSignup';
import { tenantOrigin } from '@/lib/tenantUrl';
import { normaliseSignupFrom } from '@shared/selfServeSignup';

/**
 * Where "Sign up" goes on app.opalswift.com, which has no studio to join:
 * the studio's own signup when self-serve is on, otherwise OpalSwift HQ's
 * enquiry form (hq.<root domain>/inquire).
 */
export function platformSignupUrl(search = typeof window === 'undefined' ? '' : window.location.search): string {
  if (!isSelfServeSignupEnabled()) return `${tenantOrigin('hq')}/inquire?src=app`;
  return `${SELF_SERVE_PATH}${signupFieldQuery(search)}`;
}

/**
 * Keeps the website's ?field= and ?from=. A field page sends /signup?from=photographer, or, for a
 * visitor who came by a shared link, both: /signup?from=<the link's tag>&field=photographer. The
 * set-up wizard starts from the field, and the studio keeps the tag (tenants.signup_from).
 */
function signupFieldQuery(search: string): string {
  const params = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const key of ['field', 'from']) {
    const value = normaliseSignupFrom(params.get(key));
    if (value) kept.set(key, value);
  }
  const query = kept.toString();
  return query ? `?${query}` : '';
}

/**
 * Pages that only work for one studio (its classes, booking, shop, enrolment, forms).
 * On the platform host they show a notice instead of waiting for a studio.
 */
export function isStudioOnlyPath(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, '') || '/';
  return (
    p === '/classes' ||
    p === '/enrol' ||
    p === '/inquire' ||
    p === '/book' ||
    p === '/shop' ||
    p.startsWith('/book/') ||
    p.startsWith('/f/')
  );
}

/** Opens the platform signup destination (an absolute URL leaves the app). */
export function goToPlatformSignup(navigate: (to: string, opts?: { replace?: boolean }) => void, replace = false): void {
  const url = platformSignupUrl();
  if (/^https?:\/\//.test(url)) {
    if (replace) window.location.replace(url);
    else window.location.assign(url);
  } else {
    navigate(url, { replace });
  }
}
