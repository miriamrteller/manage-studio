/**
 * google-calendar-freebusy
 * Returns the busy intervals for a tenant over [time_min, time_max]: the studio's own
 * "Times you can't do" (scheduling_blocks) plus Google Calendar busy times when connected.
 * Used by the shoot request calendar on the Book page, which greys out taken days.
 * Returns { connected: false } (with the studio's own blocked times) when Google is not
 * connected. If Google fails, the blocked times are still returned, so days off never show free.
 */
import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { freeBusy, getValidAccessToken } from "../_shared/google-calendar.ts";
import { withMonitoring } from "../_shared/monitoring.ts";

Deno.serve(withMonitoring("google-calendar-freebusy", async (req) => {
  const opt = handleOptions(req);
  if (opt) return opt;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  let body: { subdomain?: string; time_min?: string; time_max?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid body" }, 400);
  }
  if (!body.subdomain || !body.time_min || !body.time_max) {
    return jsonResponse({ error: "subdomain, time_min and time_max are required" }, 400);
  }

  const service = createServiceClient();
  const { data: tenant } = await service
    .from("tenants")
    .select("id")
    .eq("subdomain", body.subdomain)
    .maybeSingle();
  if (!tenant?.id) return jsonResponse({ error: "Tenant not found" }, 404);

  // Days off the studio added itself count as busy too, Google or not.
  const { data: blockRows } = await service
    .from("scheduling_blocks")
    .select("start_time, end_time")
    .eq("tenant_id", tenant.id)
    .lt("start_time", body.time_max)
    .gt("end_time", body.time_min);
  const blocked = (blockRows ?? []).map((b) => ({
    start: String(b.start_time),
    end: String(b.end_time),
  }));

  const conn = await getValidAccessToken(service, tenant.id as string);
  if (!conn) return jsonResponse({ connected: false, busy: blocked });

  try {
    const busy = await freeBusy(conn, body.time_min, body.time_max);
    return jsonResponse({ connected: true, busy: [...busy, ...blocked] });
  } catch (e) {
    return jsonResponse({
      connected: true,
      busy: blocked,
      error: e instanceof Error ? e.message : "freebusy failed",
    });
  }
}));
