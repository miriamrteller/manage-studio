/**
 * Signed OAuth `state` for Google Calendar connect.
 *
 * Format: <base64url-payload>.<base64url-hmac-sig>
 * Payload: { tid, uid, exp, n, o? } — tenant, admin user, expiry (unix s), nonce, and the
 * studio address the admin pressed Connect on (o), so they come back where they are signed in.
 *
 * Prevents account-linking CSRF: a forged state with the victim's tenant_id
 * alone is rejected because the HMAC (and uid binding) will not match.
 */

import { hmacSha256Base64url, timingSafeEqual } from "./edge-runtime/hmac.ts";
import { isGoogleMock } from "./google-calendar.ts";

export interface GoogleOAuthStatePayload {
  tid: string;
  uid: string;
  exp: number;
  n: string;
  /** Origin the admin started from, e.g. https://creativeballet.opalswift.com. Optional. */
  o?: string;
}

const STATE_TTL_SECONDS = 15 * 60;

function getSecret(): string {
  const clientSecret = Deno.env.get("GOOGLE_CALENDAR_CLIENT_SECRET") ?? "";
  if (clientSecret) return clientSecret;
  if (isGoogleMock()) return "mock-google-oauth-state-secret";
  throw new Error("GOOGLE_CALENDAR_CLIENT_SECRET env var is not set");
}

function encodeB64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

function decodeB64url(s: string): Uint8Array {
  const base64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = (4 - (base64.length % 4)) % 4;
  const binary = atob(base64 + "=".repeat(pad));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export async function signGoogleOAuthState(
  tenantId: string,
  userId: string,
  startOrigin?: string | null,
): Promise<string> {
  const payload: GoogleOAuthStatePayload = {
    tid: tenantId,
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + STATE_TTL_SECONDS,
    n: crypto.randomUUID(),
    ...(startOrigin ? { o: startOrigin } : {}),
  };
  const payloadB64 = encodeB64url(
    new TextEncoder().encode(JSON.stringify(payload)),
  );
  const sig = await hmacSha256Base64url(getSecret(), payloadB64);
  return `${payloadB64}.${sig}`;
}

/** Signature + expiry only. Returns the payload or null. Not proof of who is signed in. */
async function readSignedState(state: string): Promise<GoogleOAuthStatePayload | null> {
  try {
    const dotIdx = state.lastIndexOf(".");
    if (dotIdx === -1) return null;

    const payloadB64 = state.slice(0, dotIdx);
    const sig = state.slice(dotIdx + 1);

    const expectedSig = await hmacSha256Base64url(getSecret(), payloadB64);
    if (!timingSafeEqual(sig, expectedSig)) return null;

    const payload = JSON.parse(
      new TextDecoder().decode(decodeB64url(payloadB64)),
    ) as GoogleOAuthStatePayload;

    if (
      typeof payload.tid !== "string" ||
      typeof payload.uid !== "string" ||
      typeof payload.exp !== "number" ||
      typeof payload.n !== "string" ||
      (payload.o !== undefined && typeof payload.o !== "string")
    ) {
      return null;
    }

    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * The studio a genuine, unexpired state was made for. Used only to send the browser
 * from the platform callback (app.<root>) back to that studio's own address, where
 * the admin is signed in. Never enough to save tokens: that needs verifyGoogleOAuthState.
 */
export async function googleOAuthStateTenant(state: string): Promise<string | null> {
  return (await readSignedState(state))?.tid ?? null;
}

/**
 * The studio and the address the admin started from, for a genuine, unexpired state.
 * The caller must still check that the address is one of that studio's own
 * (tenantOwnOrigin): the state is signed, but the origin came from the browser.
 */
export async function googleOAuthStateReturn(
  state: string,
): Promise<{ tid: string; origin: string | null } | null> {
  const payload = await readSignedState(state);
  return payload ? { tid: payload.tid, origin: payload.o ?? null } : null;
}

/**
 * Verifies signature, expiry, and that tid/uid match the authenticated admin.
 * Returns the payload or null if invalid.
 */
export async function verifyGoogleOAuthState(
  state: string,
  expectedTenantId: string,
  expectedUserId: string,
): Promise<GoogleOAuthStatePayload | null> {
  const payload = await readSignedState(state);
  if (!payload) return null;
  if (payload.tid !== expectedTenantId) return null;
  if (payload.uid !== expectedUserId) return null;
  return payload;
}
