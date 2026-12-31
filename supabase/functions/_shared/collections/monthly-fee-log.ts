/** The log of the monthly payment emails (monthly-fee-reminders.ts): each goes once, and one that clearly failed is tried again. */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { mustRead } from "../edge-runtime/must-read.ts";
import { EmailBouncedError, EmailResultUnknownError } from "../email-client.ts";
import type { reportEdgeError } from "../monitoring.ts";

type Service = SupabaseClient;

/** The start of failure_reason when sending again would be wrong (retryable, below). */
const NOT_AGAIN = "Not tried again: ";

/**
 * False when the address takes no email, or when a family's email may have gone already (the mail
 * service gave no answer). The studio's own email is tried again then: hearing twice does no harm,
 * and its families wait until it has heard.
 */
function retryable(err: unknown, toStudio: boolean): boolean {
  if (err instanceof EmailBouncedError) return false;
  return toStudio || !(err instanceof EmailResultUnknownError);
}

/**
 * Takes an email's place in the log, once ever; null when it has gone (or is going) already. One the
 * mail service clearly refused is tried again by the next run.
 */
export async function claimEmail(service: Service, row: {
  tenantId: string;
  personId: string | null;
  email: string;
  template: string;
  subject: string;
  key: string;
  month: string;
  /** Kept in the log for the studio's History. */
  variables: Record<string, unknown>;
}): Promise<string | null> {
  // A failed email is outside the log's unique key, so it is looked up first.
  const before = mustRead(
    await service
      .from("notification_log")
      .select("id, failure_reason")
      .eq("tenant_id", row.tenantId)
      .eq("template_name", row.template)
      .eq("status", "failed")
      .contains("variables", { dunning_key: row.key })
      .limit(20),
    "earlier tries",
  ) as Array<{ id: string; failure_reason: string | null }> | null;
  if (before && before.length > 0) {
    if (before.some((r) => r.failure_reason?.startsWith(NOT_AGAIN))) return null;
    const { data: again, error: againError } = await service
      .from("notification_log")
      .update({ status: "pending", failure_reason: null })
      .eq("id", before[0].id)
      .eq("status", "failed")
      .select("id");
    if (againError && againError.code !== "23505") throw new Error(`could not try the email again: ${againError.message}`);
    return (again?.[0] as { id: string } | undefined)?.id ?? null;
  }
  const { data, error } = await service
    .from("notification_log")
    .insert({
      tenant_id: row.tenantId,
      recipient_person_id: row.personId,
      recipient_email: row.email,
      channel: "email",
      template_name: row.template,
      subject: row.subject,
      status: "pending",
      variables: { ...row.variables, dunning_key: row.key, monthly_fee_month: row.month },
    })
    .select("id")
    .single();
  if (error?.code === "23505") return null;
  if (error || !data) throw new Error(`could not log the email: ${error?.message ?? "no answer"}`);
  return (data as { id: string }).id;
}

/** Sends a claimed email and writes down how it went. False when it failed. */
export async function sendClaimed(
  service: Service,
  id: string,
  toStudio: boolean,
  send: () => Promise<{ id: string | null }>,
  report: typeof reportEdgeError,
): Promise<boolean> {
  try {
    const sent = await send();
    const { error } = await service.from("notification_log")
      .update({ status: "sent", sent_at: new Date().toISOString(), external_msg_id: sent.id })
      .eq("id", id);
    if (error) console.error("[monthly-fees] sent, but not marked:", id, error.message);
    return true;
  } catch (err) {
    console.error("[monthly-fees] not sent:", id, err instanceof Error ? err.message : err);
    await report(err, "monthly-fee-reminders", { notification_id: id });
    const { error } = await service.from("notification_log")
      .update({ status: "failed", failure_reason: `${retryable(err, toStudio) ? "" : NOT_AGAIN}${err instanceof Error ? err.message : "Email delivery failed"}`.slice(0, 500) })
      .eq("id", id);
    if (error) console.error("[monthly-fees] failure not marked:", id, error.message);
    return false;
  }
}
