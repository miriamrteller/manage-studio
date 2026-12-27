/**
 * google-calendar-oauth-start
 * Returns a Google OAuth consent URL for the authenticated tenant admin.
 * state is HMAC-signed (tenant + admin user + expiry) for CSRF protection.
 */
import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { buildAuthUrl, isGoogleMock } from "../_shared/google-calendar.ts";
import { signGoogleOAuthState } from "../_shared/google-oauth-state.ts";
import { TENANT_URL_COLUMNS, tenantOwnOrigin } from "../_shared/tenant-url.ts";
import { requireFeature } from "../_shared/feature-gate.ts";
import { withMonitoring } from "../_shared/monitoring.ts";

// The ONLY legitimate use of APP_URL: Google requires the redirect_uri to match
// EXACTLY the one registered, so it must be a single concrete platform origin —
// never a tenant host and never a wildcard. Parent-facing links use
// tenantBaseUrl(subdomain). See _shared/tenant-url.ts.
const APP_URL = Deno.env.get("APP_URL") ?? "";

Deno.serve(withMonitoring("google-calendar-oauth-start", async (req) => {
  const opt = handleOptions(req);
  if (opt) return opt;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const auth = await requireAuthUser(req);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);

  if (!APP_URL) {
    return jsonResponse({ error: "APP_URL is not configured on the server" }, 500);
  }

  const service = createServiceClient();
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();

  const tenantId = profile?.tenant_id as string | undefined;
  const roles = (profile?.role as string[] | null) ?? [];
  if (!tenantId || !roles.includes("tenant_admin")) {
    return jsonResponse({ error: "Admin access required" }, 403);
  }

  try {
    await requireFeature(tenantId, "scheduling:integration.google_calendar", service);
  } catch (res) {
    if (res instanceof Response) return jsonResponse({ error: "feature_not_available" }, 403);
    throw res;
  }

  // Where the admin pressed Connect (the studio's custom domain or <subdomain>.<root>):
  // Google returns to app.<root>, which then sends them back here, where they are signed in.
  // Only one of the studio's own addresses is kept; anything else falls back to the default.
  const { data: tenantRow } = await service
    .from("tenants")
    .select(TENANT_URL_COLUMNS)
    .eq("id", tenantId)
    .single();
  const startOrigin = tenantRow
    ? tenantOwnOrigin(tenantRow as { subdomain: string; custom_domain: string | null }, req.headers.get("origin"))
    : null;

  let state: string;
  try {
    state = await signGoogleOAuthState(tenantId, auth.user.id, startOrigin);
  } catch (e) {
    console.error("[google-calendar-oauth-start] state signing failed", e);
    return jsonResponse({ error: "OAuth is not configured" }, 500);
  }

  const redirectUri = `${APP_URL}/admin/setup/integrations/google/callback`;

  // In mock mode there is no real Google client; skip the consent screen and send
  // the admin straight to our callback with a stub code so the (mocked) exchange runs.
  const url = isGoogleMock()
    ? `${redirectUri}?code=mock-code&state=${encodeURIComponent(state)}`
    : buildAuthUrl(state, redirectUri);

  return jsonResponse({ url, state });
}));
