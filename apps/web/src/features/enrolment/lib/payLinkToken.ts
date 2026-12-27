import { sessionStore } from '@/lib/browserStorage';

/**
 * The payment page's secure link token, kept for this tab (bug 24 Dec 2026). The page takes
 * the token out of the address bar once it has opened (so it isn't left in history or copied
 * on), but a reload then came back with no token: the client lost their payment and was asked
 * to sign in. The token is kept here first, so a reload opens the same payment again.
 * sessionStorage: this tab only, gone when it closes, never sent to a server.
 */
const PREFIX = 'enrolPayToken:';

export function keepPayLinkToken(engagementId: string, token: string): void {
  sessionStore.setItem(`${PREFIX}${engagementId}`, token);
}

export function keptPayLinkToken(engagementId: string | undefined): string | null {
  if (!engagementId) return null;
  const token = sessionStore.getItem(`${PREFIX}${engagementId}`);
  return token && token.trim().length > 0 ? token : null;
}
