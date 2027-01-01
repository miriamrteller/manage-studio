/**
 * run-job-payment-reminders
 *
 * Daily cron (06:00 UTC, see 20261030000200). Sends the balance/deposit pay
 * link DUE_SOON_DAYS before due_date and one overdue reminder afterwards, for
 * every collectable job payment request. Idempotent per request/kind. First it retries any
 * booking whose rest could not be saved when its deposit was paid (booking-balance.ts).
 */
import { jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { rejectUnlessCron } from "../_shared/edge-runtime/cron-auth.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import {
  applyJobPaymentReminderStep,
  DUE_SOON_DAYS,
} from "../_shared/jobs/apply-request-reminder-step.ts";
import { JOB_PAYMENT_REQUEST_COLUMNS, type JobPaymentRequestRow } from "../_shared/jobs/load-request.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { COLLECTABLE_JOB_PAYMENT_STATUSES } from "../_shared/email-dist/jobPaymentRequestState.js";
import { studioDate } from "../_shared/email-dist/studioTime.js";
import { retryFailedBookingBalances } from "../_shared/payments/booking-balance.ts";
import { tellLatePayments } from "../_shared/booking-late-payment.ts";
import { tellStuckRefunds } from "../_shared/payments/stuck-refunds.ts";
import { tellUnclearCharges } from "../_shared/payments/unclear-charges.ts";

const BATCH_LIMIT = 200;

Deno.serve(withMonitoring("run-job-payment-reminders", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  const denied = rejectUnlessCron(req);
  if (denied) return denied;

  const service = createServiceClient();
  // A booking's rest that could not be saved when its deposit was paid: try again first, so
  // it is in Owed to you and gets its reminder in this same run.
  const balances = await retryFailedBookingBalances(service);
  // A refund that stopped before it finished becomes "unsure", and the studio is told once to check.
  // First, so a late payment's refund stuck this way is told about below. Nothing is refunded here.
  const stuckRefunds = await tellStuckRefunds(service).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[run-job-payment-reminders] unfinished refunds:", message);
    return { looked: 0, failed: 0, error: message };
  });
  // A card payment with no clear answer, still waiting a day later: the studio is told once to
  // check. Nothing is charged here.
  const unclearCharges = await tellUnclearCharges(service).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[run-job-payment-reminders] unclear card payments:", message);
    return { looked: 0, told: 0, failed: 0, error: message };
  });
  // A paid booking whose time went: whoever wasn't told yet is told, once. Nothing is refunded
  // here. Not being able to list them never stops the reminders; this run then answers 500.
  const latePayments = await tellLatePayments(service).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[run-job-payment-reminders] late payments:", message);
    return { looked: 0, failed: 0, error: message };
  });
  const todayIso = studioDate();
  const horizon = new Date(`${todayIso}T00:00:00Z`);
  horizon.setUTCDate(horizon.getUTCDate() + DUE_SOON_DAYS);

  const { data: rows, error } = await service
    .from("job_payment_requests")
    .select(JOB_PAYMENT_REQUEST_COLUMNS)
    .in("status", COLLECTABLE_JOB_PAYMENT_STATUSES)
    .not("due_date", "is", null)
    .lte("due_date", horizon.toISOString().slice(0, 10))
    .or("due_reminder_sent_at.is.null,overdue_reminder_sent_at.is.null")
    .limit(BATCH_LIMIT);

  if (error) {
    console.error("[run-job-payment-reminders] fetch error:", error);
    return internalError("run-job-payment-reminders", error);
  }

  const results: Record<string, string[]> = { reminded: [], skipped: [], errors: [] };
  for (const row of (rows ?? []) as unknown as JobPaymentRequestRow[]) {
    try {
      const r = await applyJobPaymentReminderStep(service, row, todayIso);
      if (r.outcome === "reminded") results.reminded.push(`${row.id}:${r.kind}`);
      else if (r.outcome === "skipped") results.skipped.push(`${row.id}:${r.reason}`);
      else results.errors.push(`${row.id}:${r.message}`);
    } catch (err) {
      console.error("[run-job-payment-reminders] unexpected:", err, { id: row.id });
      results.errors.push(`${row.id}:unexpected`);
    }
  }

  console.log("[run-job-payment-reminders] done:", { processed: rows?.length ?? 0, balances, latePayments, stuckRefunds, unclearCharges, ...results });
  // The reminders went out; a list that couldn't be read or told about is still a failed run.
  const lateFailed = "error" in latePayments || "error" in stuckRefunds || "error" in unclearCharges;
  return jsonResponse(
    { ok: !lateFailed, today: todayIso, processed: rows?.length ?? 0, balances, latePayments, stuckRefunds, unclearCharges, results },
    lateFailed ? 500 : 200,
  );
}));
