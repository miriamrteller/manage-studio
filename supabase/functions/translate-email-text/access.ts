import { jsonResponse } from "../_shared/edge-runtime/cors.ts";
import type { createServiceClient } from "../_shared/edge-runtime/supabase.ts";

export type ServiceClient = ReturnType<typeof createServiceClient>;

/** A signed-in studio admin (tenant_admin or super_admin) of one studio. */
export interface StudioAdmin {
  actorId: string;
  tenantId: string;
}

/** The caller's studio, or the response to send when they may not use the AI helpers. */
export async function requireStudioAdmin(
  req: Request,
  service: ServiceClient,
): Promise<StudioAdmin | Response> {
  const token = (req.headers.get("authorization") ?? "").replace("Bearer ", "");
  if (!token) return jsonResponse({ error: "Missing authorization" }, 401);

  const { data: { user }, error: authError } = await service.auth.getUser(token);
  if (authError || !user) return jsonResponse({ error: "Unauthorized" }, 401);

  const { data: profile } = await service
    .from("user_profiles")
    .select("id, tenant_id, role")
    .eq("id", user.id)
    .single();
  const roles = (profile?.role as string[] | null) ?? [];
  if (!profile?.tenant_id || (!roles.includes("tenant_admin") && !roles.includes("super_admin"))) {
    return jsonResponse({ error: "Forbidden" }, 403);
  }
  return { actorId: profile.id as string, tenantId: profile.tenant_id as string };
}

/** Daily limits for one task, counted from its own audit_log action. */
export interface DailyLimit {
  action: string;
  perStudio: number;
  platform: number;
}

function startOfUtcDay(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

/**
 * True when the studio or the whole platform has used up today's (UTC) calls for this task.
 * Fails closed: when a count can't be read, nothing goes to the model.
 */
export async function dailyLimitReached(
  service: ServiceClient,
  tenantId: string,
  limit: DailyLimit,
): Promise<boolean> {
  const since = startOfUtcDay(new Date());
  const { count: studioCount, error: studioError } = await service
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("action", limit.action)
    .gte("created_at", since);
  if (studioError || (studioCount ?? 0) >= limit.perStudio) return true;
  const { count: platformCount, error: platformError } = await service
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("action", limit.action)
    .gte("created_at", since);
  return Boolean(platformError) || (platformCount ?? 0) >= limit.platform;
}
