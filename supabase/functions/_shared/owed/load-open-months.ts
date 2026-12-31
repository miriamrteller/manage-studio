import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import type { OwedMonthsRow } from "../email-dist/owed.js";
import { personGetsReminders } from "../email-dist/personStatus.js";
import { MONTHLY_REMINDER_KEY, nextMonthlyReminder } from "../email-dist/monthlyFees.js";
import { studioDate } from "../email-dist/studioTime.js";
import { isReleaseIdFor } from "../email-dist/releases.js";
import { isEarlyTenant } from "../ideas/flow.ts";
import { mustRead } from "../edge-runtime/must-read.ts";
import {
  loadOpenMonthlyFees,
  monthlyFeeRecipients,
  monthlyFeesSent,
  monthlyReminderSetting,
  type OpenMonthlyFee,
} from "../collections/monthly-fees.ts";

/**
 * Months of class fees still open, for Owed to you, with when the family was reminded and when the
 * next reminder goes (only when one really will: the same rules as the reminders themselves). The
 * reminder's dates are for the studio: they are left out when they can't be read, the money never is.
 * `parts`: what is left of a month paid in part, once money paid ahead is taken off.
 */
export async function loadOpenMonthRows(
  service: SupabaseClient,
  input: { tenantId: string; personId: string | null; today?: string },
): Promise<{ rows: OwedMonthsRow[]; parts: Array<{ engagementId: string; period: string; leftMinor: number }> }> {
  const today = input.today ?? studioDate();
  const month = today.slice(0, 7);
  const open = await loadOpenMonthlyFees(service, { ...input, today });
  const parts = open.flatMap((f) => (f.part ? [{ engagementId: f.engagementId, ...f.part }] : []));
  const fees = open
    // A family whose card is charged each month: only the months the charge has passed by. This
    // month's is charged tonight, or has its own line when it failed.
    .filter((f) => f.byHand || f.months[0] < month)
    // What is left of a month paid in part has its own line.
    .map((f) => (f.part && f.months[0] === f.part.period ? { ...f, months: f.months.slice(1), amounts: f.amounts.slice(1) } : f))
    .filter((f) => f.months.length > 0);
  if (fees.length === 0) return { rows: [], parts };
  const dates = await reminderDates(service, input.tenantId, fees, today).catch((err) => {
    console.error("[owed] reminder dates:", err instanceof Error ? err.message : err);
    return () => ({ reminded_on: null, remind_on: null });
  });
  const rows = fees.map((f) => ({
    engagement_id: f.engagementId,
    person_id: f.personId,
    person_name: f.personName,
    class_name: f.className,
    currency: f.currency,
    months: f.months,
    amounts: f.amounts,
    ...dates(f),
  }));
  return { rows, parts };
}

type Dates = Pick<OwedMonthsRow, "reminded_on" | "remind_on">;

async function reminderDates(
  service: SupabaseClient,
  tenantId: string,
  fees: OpenMonthlyFee[],
  today: string,
): Promise<(fee: OpenMonthlyFee) => Dates> {
  const month = today.slice(0, 7);
  const [setting, sentOn, tenant, reached] = await Promise.all([
    monthlyReminderSetting(service, tenantId),
    monthlyFeesSent(service, tenantId, month),
    service.from("tenants").select("subdomain, early_features").eq("id", tenantId).maybeSingle(),
    monthlyFeeRecipients(service, tenantId, fees.filter((f) => f.byHand && f.months.includes(month) && personGetsReminders(f.personStatus)).map((f) => f.personId)),
  ]);
  const studio = mustRead(tenant, "the studio") as { subdomain?: string | null; early_features?: boolean | null } | null;
  const on = setting.on && !!studio && isReleaseIdFor(MONTHLY_REMINDER_KEY, today, isEarlyTenant(studio));
  const willHear = (f: OpenMonthlyFee) => f.byHand && f.months.includes(month) && reached.has(f.personId);
  return (fee) => {
    const first = sentOn(fee.engagementId, "first");
    const second = sentOn(fee.engagementId, "second");
    const next = on && willHear(fee)
      ? nextMonthlyReminder(today, setting.days, { notice: sentOn("studio", "notice"), first, second })
      : null;
    return { reminded_on: second ?? first, remind_on: next?.on ?? null };
  };
}
