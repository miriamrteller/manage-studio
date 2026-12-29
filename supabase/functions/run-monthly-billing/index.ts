import { z } from "npm:zod@4.6.7";
import { jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { rejectUnlessCron } from "../_shared/edge-runtime/cron-auth.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { runBillingSchedule } from "../_shared/payments/renewal-billing.ts";
import {
  currentPeriodYmJerusalem,
} from "../_shared/payments/billing-time.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { studioDate } from "../_shared/email-dist/studioTime.js";

const BATCH_LIMIT = 50;

const BodySchema = z.object({
  mode: z.enum(["batch", "single"]).optional(),
  schedule_id: z.string().guid().optional(),
});

Deno.serve(withMonitoring("run-monthly-billing", async (req) => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const denied = rejectUnlessCron(req);
  if (denied) return denied;

  let body: z.infer<typeof BodySchema> = { mode: "batch" };
  try {
    const raw = await req.text();
    if (raw) body = BodySchema.parse(JSON.parse(raw));
  } catch {
    return jsonResponse({ error: "Invalid body" }, 400);
  }

  const service = createServiceClient();
  const today = studioDate();
  const periodYm = currentPeriodYmJerusalem();

  let query = service
    .from("billing_schedules")
    .select(
      "id, tenant_id, engagement_id, billing_account_id, next_billing_date, next_attempt_at, attempt_count, payment_method_token_id",
    )
    .eq("status", "active")
    .limit(BATCH_LIMIT);

  if (body.mode === "single" && body.schedule_id) {
    query = query.eq("id", body.schedule_id);
  } else {
    query = query.or(
      `and(next_attempt_at.not.is.null,next_attempt_at.lte.${new Date().toISOString()}),and(next_attempt_at.is.null,next_billing_date.lte.${today})`,
    );
  }

  const { data: schedules, error } = await query;
  if (error) {
    return internalError("run-monthly-billing", error);
  }

  let processed = 0;
  let charged = 0;
  let failed = 0;
  let notTried = 0;

  for (const schedule of schedules ?? []) {
    processed += 1;
    const result = await runBillingSchedule(
      service,
      {
        id: schedule.id as string,
        tenant_id: schedule.tenant_id as string,
        engagement_id: schedule.engagement_id as string,
        billing_account_id: schedule.billing_account_id as string | null,
        attempt_count: schedule.attempt_count as number,
        next_billing_date: schedule.next_billing_date as string | null,
      },
      periodYm,
    );

    if (result.outcome === "charged") {
      charged += 1;
    } else if (result.outcome === "not_tried") {
      notTried += 1;
    } else {
      failed += 1;
    }
  }

  return jsonResponse({ ok: true, processed, charged, failed, notTried });
}));
