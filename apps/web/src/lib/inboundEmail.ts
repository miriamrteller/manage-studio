/**
 * The email domain that receives mail for studios (Email Routing catch-all →
 * workers/lead-email-ingest): leads-<studio>@ and payments-<studio>@. Dev roots are never
 * email domains, so they fall back to the live one.
 */
export function inboundEmailDomain(): string {
  const root: string = import.meta.env.VITE_APP_ROOT_DOMAIN || '';
  return root && !root.includes('localhost') && !root.includes(':') ? root : 'opalswift.com';
}
