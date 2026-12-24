/**
 * run-enrolment-payment-dunning
 *
 * Daily cron at 03:00 Asia/Jerusalem (00:00 UTC in winter / 01:00 UTC in summer).
 * Invoke via pg_cron net.http_post with x-cron-secret, or POST manually with CRON_SECRET.
 *
 * Processes unpaid pending_payment engagements on Day 3 / 7 / 14 ladder.
 */

import { jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { rejectUnlessCron } from "../_shared/edge-runtime/cron-auth.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { applyEnrolmentPaymentDunningStep } from "../_shared/collections/apply-enrolment-payment-dunning-step.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { tenantBaseUrlFor } from "../_shared/tenant-url.ts";

const BATCH_LIMIT = 100;

Deno.serve(withMonitoring("run-enrolment-payment-dunning", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const denied = rejectUnlessCron(req);
  if (denied) return denied;

  const service = createServiceClient();
  const nowIso = new Date().toISOString();
  // Each reminder's pay link opens on that client's own studio address, never the platform's.
  const baseByTenant = new Map<string, string>();
  const studioBaseUrl = async (tenantId: string): Promise<string> => {
    if (!baseByTenant.has(tenantId)) {
      baseByTenant.set(tenantId, await tenantBaseUrlFor(service, tenantId).catch(() => ""));
    }
    return baseByTenant.get(tenantId) ?? "";
  };

  // Pay-at-the-studio tenants are included: the step applies their longer ladder
  // (reminders on day 14 / 25 with the studio's instructions, cancel on day 30).
  const { data: rows, error } = await service
    .from("engagements")
    .select("id, tenant_id")
    .eq("status", "pending_payment")
    .lt("payment_dunning_attempt_count", 3)
    .or(
      `payment_dunning_next_at.lte.${nowIso},and(payment_dunning_next_at.is.null,payment_dunning_attempt_count.eq.0)`,
    )
    .limit(BATCH_LIMIT);

  if (error) {
    console.error("[run-enrolment-payment-dunning] fetch error:", error);
    return internalError("run-enrolment-payment-dunning", error);
  }

  const engagements = rows ?? [];

  if (engagements.length === BATCH_LIMIT) {
    console.warn(
      "[run-enrolment-payment-dunning] WARNING: query returned BATCH_LIMIT rows — " +
        "there may be more unprocessed records. Consider increasing run frequency.",
    );
  }

  const results: Record<string, string[]> = {
    reminded: [],
    cancelled: [],
    skipped: [],
    errors: [],
  };

  for (const row of engagements) {
    try {
      const result = await applyEnrolmentPaymentDunningStep(
        service,
        row.id as string,
        await studioBaseUrl(row.tenant_id as string),
      );

      if (result.outcome === "reminded") {
        results.reminded.push(row.id as string);
      } else if (result.outcome === "cancelled") {
        results.cancelled.push(row.id as string);
      } else if (result.outcome === "skipped") {
        results.skipped.push(`${row.id}:${result.reason}`);
      } else {
        results.errors.push(`${row.id}:${result.message}`);
      }
    } catch (err) {
      console.error("[run-enrolment-payment-dunning] unexpected error:", err, { id: row.id });
      results.errors.push(`${row.id}:unexpected`);
    }
  }

  console.log("[run-enrolment-payment-dunning] done:", {
    processed: engagements.length,
    ...results,
  });

  return jsonResponse({
    ok: true,
    processed: engagements.length,
    results,
  });
}));
