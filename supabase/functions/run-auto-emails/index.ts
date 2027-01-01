/**
 * run-auto-emails — pg_cron every morning (…_auto_emails.sql): the studio's own automatic emails
 * (owner, 22 Dec 2026). Sends each switched-on email to whoever it is due for today, once each.
 * Nothing goes out on Shabbat or holidays; those emails go the next working day.
 * See _shared/auto-email-send.ts and packages/shared/src/autoEmails.ts.
 *
 * Also the monthly payment reminders (_shared/collections/monthly-fee-reminders.ts), here because
 * the project is at its Edge Function limit.
 *
 * Auth: x-cron-secret / Bearer CRON_SECRET. Fails closed when unset.
 */
import { internalError, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { rejectUnlessCron } from "../_shared/edge-runtime/cron-auth.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { reportEdgeError, withMonitoring } from "../_shared/monitoring.ts";
import { runMonthlyFeeReminders } from "../_shared/collections/monthly-fee-reminders.ts";
import { TENANT_SENDER_COLUMNS } from "../_shared/notification-from.ts";
import { TENANT_URL_COLUMNS } from "../_shared/tenant-url.ts";
import { runAutoEmails, type AutoEmailTenant, type Counts } from "../_shared/auto-email-send.ts";
import { parseAutoEmailRule, type AutoEmailRule } from "../_shared/email-dist/autoEmails.js";
import { studioDate } from "../_shared/email-dist/studioTime.js";

Deno.serve(withMonitoring("run-auto-emails", async (req) => {
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  const denied = rejectUnlessCron(req);
  if (denied) return denied;

  const service = createServiceClient();
  const today = studioDate();
  const own = await sendStudiosOwnEmails(service, today);

  // After the studios' own emails and on its own, whatever happened to them.
  const monthlyFees = await runMonthlyFeeReminders(service, today).catch(async (err) => {
    console.error("[run-auto-emails] monthly fees:", err);
    await reportEdgeError(err, "run-auto-emails", { step: "monthly_fees" });
    return { error: true };
  });
  if ("error" in own) return internalError("run-auto-emails", own.error);
  return jsonResponse({ ...own, monthlyFees });
}));

type OwnEmails = ({ studios: number } & Counts) | { error: unknown };

async function sendStudiosOwnEmails(service: ReturnType<typeof createServiceClient>, today: string): Promise<OwnEmails> {
  const { data: ruleRows, error: ruleError } = await service
    .from("auto_emails")
    .select("id, tenant_id, name, event, direction, days, offering_id, kind, words, enabled, enabled_since, starter, gift")
    .eq("enabled", true);
  if (ruleError) return { error: ruleError };

  const rulesOf = new Map<string, AutoEmailRule[]>();
  for (const row of (ruleRows ?? []) as Array<Record<string, unknown>>) {
    const rule = parseAutoEmailRule(row);
    if (!rule) continue;
    const tenantId = row.tenant_id as string;
    rulesOf.set(tenantId, [...(rulesOf.get(tenantId) ?? []), rule]);
  }
  const counts: Counts = { sent: 0, skipped: 0, failed: 0 };
  if (rulesOf.size === 0) return { studios: 0, ...counts };

  const { data: tenantRows, error: tenantError } = await service
    .from("tenants")
    .select(`id, name, primary_color, class_reminders, teaches_classes, currency, ${TENANT_URL_COLUMNS}, ${TENANT_SENDER_COLUMNS}`)
    .in("id", [...rulesOf.keys()]);
  if (tenantError) return { error: tenantError };

  for (const tenant of (tenantRows ?? []) as AutoEmailTenant[]) {
    try {
      await runAutoEmails(service, tenant, rulesOf.get(tenant.id) ?? [], today, counts);
    } catch (err) {
      console.error(`[run-auto-emails] ${tenant.id}:`, err);
      counts.failed += 1;
    }
  }
  return { studios: (tenantRows ?? []).length, ...counts };
}
