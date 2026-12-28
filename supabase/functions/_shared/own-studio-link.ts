/**
 * Separate logins per studio, on app.<root> (28 Dec 2026). A login under a studio's private key
 * (an owner whose email already had a login when they opened their studio, or anyone at a studio
 * with separate logins) can't be found from app.<root>, which only knows the typed email. When
 * someone asks to sign in there, this sends each such login of the email a sign-in email that
 * opens its own studio's address (send-auth-email, sendsToOwnStudio with keyLogin).
 *
 * The caller always answers the same, whether or not anything was sent, so the page never shows
 * whether an email is known or names a studio. Rate-limited per studio and email.
 */
import { checkAndIncrementAttempt } from "./rate-limit.ts";
import { appRootDomain, isPlatformAppPage } from "./tenant-url.ts";
import { studioLoginKey } from "./email-dist/studioLogin.js";

export interface OwnStudioLinkClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  from(table: string): {
    select(cols: string): {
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

/** Sends the own-studio sign-in email to each key login of `email`. Returns how many were sent. */
export async function sendOwnStudioLinks(
  service: OwnStudioLinkClient,
  email: string,
  redirectTo: string,
  rootDomain: string = appRootDomain(),
): Promise<number> {
  if (!ownStudioLinkAllowed(redirectTo, rootDomain)) return 0;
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
    const limit = await checkAndIncrementAttempt(service, tenantId, `ownstudio:${email}`, "email");
    if (!limit.allowed) continue;
    // deno-lint-ignore no-await-in-loop
    const { error } = await service.auth.signInWithOtp({ email: key, options: { shouldCreateUser: false, emailRedirectTo: redirectTo } });
    if (!error) sent++;
  }
  return sent;
}
