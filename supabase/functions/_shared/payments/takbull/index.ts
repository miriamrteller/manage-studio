import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { isDatabaseFailure, mustRead } from "../../edge-runtime/must-read.ts";
import { TakbullClient, type TakbullApi, type TakbullCredentials } from "./client.ts";
import { getPlatformTakbullCredentials, getTakbullCredentials } from "./credentials.ts";
import { PLATFORM_HQ_SUBDOMAIN } from "../../email-dist/platformPlan.js";
import { MockTakbullApi } from "./mock.ts";

function envFlag(name: string): boolean {
  return (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(name) === "true";
}

/**
 * The studio's Takbull account: the live client with its own keys, or the in-memory mock
 * when TAKBULL_MOCK=true (tests and dev only). Throws TakbullNotConnectedError when the
 * studio has no keys saved.
 */
export async function takbullApiForTenant(service: SupabaseClient, tenantId: string): Promise<TakbullApi> {
  const credentials = await getTakbullCredentials(service, tenantId);
  if (envFlag("TAKBULL_MOCK")) return new MockTakbullApi(credentials.apiKey);
  return new TakbullClient({ credentials });
}

/**
 * The studio whose own Takbull account takes OpalSwift's plan payments: HQ (owner, 23 Dec 2026),
 * once its keys are saved in its Settings → Payments. Null until then. Throws when we couldn't look:
 * "no keys" there means using the other account.
 */
export async function platformBillingHq(service: SupabaseClient): Promise<{ tenantId: string; credentials: TakbullCredentials } | null> {
  const data = mustRead(await service.from("tenants").select("id").eq("subdomain", PLATFORM_HQ_SUBDOMAIN).maybeSingle(), "OpalSwift's own studio");
  const tenantId = (data as { id?: string } | null)?.id;
  if (!tenantId) return null;
  try {
    return { tenantId, credentials: await getTakbullCredentials(service, tenantId) };
  } catch (err) {
    if (isDatabaseFailure(err)) throw err;
    return null;
  }
}

/**
 * OpalSwift's own Takbull account for its plan payments: HQ's saved keys, or, while HQ has none
 * (the dev site), the keys in Platform → Billing. Throws PlatformTakbullNotConnectedError.
 */
export async function takbullApiForPlatform(service: SupabaseClient): Promise<TakbullApi> {
  const credentials = (await platformBillingHq(service))?.credentials ?? (await getPlatformTakbullCredentials(service));
  if (envFlag("TAKBULL_MOCK")) return new MockTakbullApi(credentials.apiKey);
  return new TakbullClient({ credentials });
}
