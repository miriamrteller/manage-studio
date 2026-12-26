/**
 * Hostnames that never identify a tenant.
 *
 * `www`/`app`/`api`/... are infrastructure names: `app.opalswift.com` serves the
 * tenant-less shell (signup, post-payment onboarding, session handoff), so it must
 * resolve to null rather than looking up a tenant called "app".
 *
 * The database's `is_reserved_subdomain()` refuses the same names when a studio is set up.
 *
 * No imports on purpose: the app Worker (worker/) uses this list too.
 */
export const RESERVED_SUBDOMAINS: ReadonlySet<string> = new Set([
  // Local hosts (dev only; the database never sees these).
  '127',
  '0',
  // The same names as is_reserved_subdomain() in the database. The guard test
  // reserved-subdomains-match-database.test.ts fails when the two lists differ.
  'opalswift', 'www', 'app', 'api', 'admin', 'auth',
  'mail', 'smtp', 'imap', 'ftp', 'cdn', 'static', 'assets', 'media',
  'dev', 'staging', 'test', 'qa', 'demo', 'preview',
  'status', 'docs', 'help', 'support', 'billing', 'account', 'blog',
  'localhost', 'postmaster', 'webmaster', 'hostmaster', 'abuse', 'security',
  'hello', 'info', 'contact', 'sales', 'team', 'noreply', 'no-reply',
  'donotreply', 'do-not-reply', 'notifications', 'notify', 'alerts',
  'bounce', 'bounces', 'feedback', 'marketing', 'newsletter', 'root',
]);
