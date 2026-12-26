/**
 * Hostnames that never identify a tenant.
 *
 * `www`/`app`/`api`/... are infrastructure names: `app.opalswift.com` serves the
 * tenant-less shell (signup, post-payment onboarding, session handoff), so it must
 * resolve to null rather than looking up a tenant called "app".
 *
 * Keep in sync with `is_reserved_subdomain()` in the database, which enforces the
 * same list at provisioning time.
 *
 * No imports on purpose: the app Worker (worker/) uses this list too.
 */
export const RESERVED_SUBDOMAINS: ReadonlySet<string> = new Set([
  'localhost',
  '127',
  '0',
  'www',
  'app',
  'api',
  'admin',
  'auth',
  'mail',
  'static',
  'assets',
  'cdn',
]);
