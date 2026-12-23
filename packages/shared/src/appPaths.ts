/** App addresses that both the app and the server (emails, redirects) use. */
export const CLIENT_PORTAL_PATH = '/dashboard/portal';

/**
 * Where SmugMug sends the photographer back. The same for every studio (custom domains too):
 * photographers type it into SmugMug when they apply for their key, so it must not change.
 */
export const SMUGMUG_CALLBACK_PATH = '/admin/setup/integrations/smugmug/callback';

/** The order's payment page in the client's portal (signed in, from the photo shop). */
export function photoOrderPaymentPath(engagementId: string, orderId: string): string {
  return `${CLIENT_PORTAL_PATH}/photo-order/${engagementId}/${orderId}`;
}

/**
 * The same payment page opened from an email with no sign-in (owner, 23 Dec 2026: fewest steps
 * to payment, signed links). The token is the order's payment request token (as on /pay/:token)
 * and opens this order's payment only: the gallery and downloads stay behind sign-in.
 */
export function photoOrderPayLinkPath(payToken: string): string {
  return `/photo-order/${payToken}`;
}
