/**
 * One row in notification_log for an email that went out (or failed), so it shows in the
 * studio's Notifications › History. History reads only notification_log, so every email
 * a studio's client gets must write its row here once (#1318: the booking confirmed, contract
 * and signed-copy emails were sent but never shown).
 *
 * Never throws and never stops the email: a refused row is reported in the log.
 */

/** The one table call this needs, so tests can pass a small fake. */
export interface HistoryClient {
  from(table: "notification_log"): {
    insert(row: Record<string, unknown>): PromiseLike<{ error: { message: string } | null }>;
  };
}

export interface SentEmailRow {
  tenantId: string;
  to: string;
  /** notification_log.template_name: the email's key (its name in History: loggedEmailNameKey). */
  templateName: string;
  subject?: string | null;
  status: "sent" | "failed";
  failureReason?: string | null;
  externalId?: string | null;
  personId?: string | null;
  /** Ids that help the studio find what it was about (never names or contact details). */
  variables?: Record<string, unknown>;
}

export async function recordSentEmail(client: HistoryClient, row: SentEmailRow): Promise<boolean> {
  try {
    const now = new Date().toISOString();
    const { error } = await client.from("notification_log").insert({
      tenant_id: row.tenantId,
      recipient_person_id: row.personId ?? null,
      recipient_email: row.to,
      channel: "email",
      template_name: row.templateName,
      subject: row.subject || null,
      variables: row.variables ?? {},
      external_msg_id: row.externalId ?? null,
      status: row.status,
      failure_reason: row.failureReason ?? null,
      sent_at: row.status === "sent" ? now : null,
    });
    if (error) {
      console.error(`[sent-email-history] ${row.templateName}: ${error.message}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[sent-email-history] ${row.templateName}:`, err instanceof Error ? err.message : err);
    return false;
  }
}
