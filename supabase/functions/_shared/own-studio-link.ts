/**
 * Separate logins per studio, on app.<root> (28 Dec 2026). A login under a studio's private key
 * (an owner whose email already had a login when they opened their studio, or anyone at a studio
 * with separate logins) can't be found from app.<root>, which only knows the typed email. When
 * someone asks to sign in there, this sends each such login of the email a sign-in email that
 * opens its own studio's address (send-auth-email, sendsToOwnStudio with keyLogin).
 *
 * The caller answers at once and does this afterwards, the same whether or not anything is sent,
 * so neither the answer nor its timing shows whether an email is known, and no studio is named.
 *
 * Limits (each counted in verification_attempts, per rolling hour), so repeated tries can't
 * flood a person or use up the Auth email limit other people's sign-ins depend on:
 *   - per sender (IP): OWN_STUDIO_LINK_LIMITS.perSender asks, counted for every ask;
 *   - per address: OWN_STUDIO_LINK_LIMITS.perAddress emails;
 *   - for everyone together: OWN_STUDIO_LINK_LIMITS.overall emails.
 */
import { PLATFORM_HQ_SUBDOMAIN } from "./email-dist/platformPlan.js";
import { normaliseContactPoint } from "./rate-limit.ts";
import { appRootDomain, isPlatformAppPage } from "./tenant-url.ts";
import { studioLoginKey } from "./email-dist/studioLogin.js";

export const OWN_STUDIO_LINK_LIMITS = { perSender: 5, perAddress: 2, overall: 30 } as const;

export interface OwnStudioLinkClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  from(table: string): {
    select(cols: string): {
      eq(col: string, value: string): { maybeSingle(): PromiseLike<{ data: unknown }> };
      ilike(col: string, value: string): PromiseLike<{ data: unknown }>;
      in(col: string, values: string[]): PromiseLike<{ data: unknown }>;
    };
  };
  auth: {
    admin: { getUserById(id: string): PromiseLike<{ data: { user: { email?: string | null } | null } }> };
    signInWithOtp(args: {
      email: string;
      options: { shouldCreateUser: boolean; emailRedirectTo: string };
    }): PromiseLike<{ error: { message: string } | null }>;
  };
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Only a sign-in page on app.<root> may ask: anywhere else the studio's own page already knows. */
export function ownStudioLinkAllowed(redirectTo: string | null, rootDomain: string): boolean {
  return !!redirectTo && isPlatformAppPage(redirectTo, rootDomain);
}

/**
 * Counts one more under `contactPoint` (rolling hour, increment_verification_attempt) and says
 * whether the count is still within `max`. A failed count is treated as over the limit.
 */
async function withinHourlyLimit(service: OwnStudioLinkClient, tenantId: string, contactPoint: string, max: number): Promise<boolean> {
  try {
    const { data, error } = await service.rpc("increment_verification_attempt", {
      p_tenant_id: tenantId,
      p_contact_point: contactPoint,
      p_channel: "email",
    });
    if (error) return false;
    const row = (Array.isArray(data) ? data[0] : data) as { attempt_count?: number } | null;
    const count = Number(row?.attempt_count ?? Number.POSITIVE_INFINITY);
    return count <= max;
  } catch {
    return false;
  }
}

/** Sends the own-studio sign-in email to each key login of `email`. Returns how many were sent. */
export async function sendOwnStudioLinks(
  service: OwnStudioLinkClient,
  email: string,
  redirectTo: string,
  ip: string | null,
  rootDomain: string = appRootDomain(),
): Promise<number> {
  if (!ownStudioLinkAllowed(redirectTo, rootDomain)) return 0;
  // Every count lives under OpalSwift's own studio (HQ), as for starting a studio.
  const { data: hq } = await service.from("tenants").select("id").eq("subdomain", PLATFORM_HQ_SUBDOMAIN).maybeSingle();
  const hqId = (hq as { id?: string } | null)?.id;
  if (!hqId) return 0;
  if (ip && !(await withinHourlyLimit(service, hqId, `ownstudio-ip:${normaliseContactPoint(ip)}`, OWN_STUDIO_LINK_LIMITS.perSender))) return 0;
  const { data: profiles } = await service.from("user_profiles").select("id, tenant_id").ilike("email", escapeLike(email));
  const rows = ((profiles ?? []) as Array<{ id: string; tenant_id: string | null }>).filter((p) => !!p.tenant_id);
  if (rows.length === 0) return 0;
  const { data: tenants } = await service.from("tenants").select("id, separate_logins").in("id", rows.map((r) => r.tenant_id as string));
  const separate = new Set(
    ((tenants ?? []) as Array<{ id: string; separate_logins: boolean | null }>).filter((t) => t.separate_logins === true).map((t) => t.id),
  );
  let sent = 0;
  for (const row of rows) {
    const tenantId = row.tenant_id as string;
    if (!separate.has(tenantId)) continue;
    const key = await studioLoginKey(tenantId, email);
    // deno-lint-ignore no-await-in-loop
    const { data: user } = await service.auth.admin.getUserById(row.id);
    if (String(user?.user?.email ?? "").toLowerCase() !== key) continue;
    // deno-lint-ignore no-await-in-loop
    if (!(await withinHourlyLimit(service, hqId, `ownstudio:${email}`, OWN_STUDIO_LINK_LIMITS.perAddress))) continue;
    // deno-lint-ignore no-await-in-loop
    if (!(await withinHourlyLimit(service, hqId, "ownstudio:all", OWN_STUDIO_LINK_LIMITS.overall))) break;
    // deno-lint-ignore no-await-in-loop
    const { error } = await service.auth.signInWithOtp({ email: key, options: { shouldCreateUser: false, emailRedirectTo: redirectTo } });
    if (!error) sent++;
  }
  return sent;
}
