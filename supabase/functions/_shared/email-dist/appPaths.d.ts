/** App addresses that both the app and the server (emails, redirects) use. */
export declare const CLIENT_PORTAL_PATH = "/dashboard/portal";
/**
 * Where SmugMug sends the photographer back. The same for every studio (custom domains too):
 * photographers type it into SmugMug when they apply for their key, so it must not change.
 */
export declare const SMUGMUG_CALLBACK_PATH = "/admin/setup/integrations/smugmug/callback";
/** The order's payment page in the client's portal (also linked from the emails). */
export declare function photoOrderPaymentPath(engagementId: string, orderId: string): string;
//# sourceMappingURL=appPaths.d.ts.map