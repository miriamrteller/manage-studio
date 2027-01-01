/**
 * One plain announcement email (no React), logged in notification_log under a
 * dunning_key so a retry never sends twice. Used by the photo shop and the
 * studio shop. A failed send is logged, never thrown.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { sendHtmlEmail } from "./email-client.ts";
import { renderAdminAnnouncementHtml } from "./render-admin-announcement-email.ts";
import { resolveTenantSender, type TenantSenderInput } from "./notification-from.ts";
import { paymentReplyTo, type ReplySubject } from "./email-reply/reply-address.ts";
import { languageOf, type Language } from "./email-dist/i18n/languages.js";

/** True when an email with this dunning_key was already sent (or is on its way). */
export async function announcementAlreadySent(service: SupabaseClient, tenantId: string, key: string): Promise<boolean> {
  const { data } = await service
    .from("notification_log")
    .select("id")
    .eq("tenant_id", tenantId)
    .filter("variables->>dunning_key", "eq", key)
    .in("status", ["sent", "delivered", "read", "pending"])
    .limit(1)
    .maybeSingle();
  return Boolean(data);
}

export interface LoggedAnnouncement {
  /** The tenant row: name, language_default, colours and the sender columns. */
  tenant: Record<string, unknown>;
  tenantId: string;
  to: string;
  personId: string | null;
  key: string;
  templateName: string;
  subject: string;
  body: string;
  /** The language subject and body are in. Default: the studio's. Client emails pass the client's. */
  language?: Language;
  /** Extra variables stored with the log row (e.g. the order id). */
  variables?: Record<string, unknown>;
  /**
   * The payment this email asks for: its private Reply-To, so a reply with a payment
   * screenshot is saved on it (owner, 24 Dec 2026). Left out: the studio's own inbox.
   */
  replyFor?: ReplySubject;
}

/** Renders and sends it. Never throws: a failure comes back as its reason. */
async function deliver(service: SupabaseClient, p: LoggedAnnouncement): Promise<{ failure: string | null; externalId: string | null }> {
  try {
    const sender = resolveTenantSender(p.tenant as unknown as TenantSenderInput);
    const language = p.language ?? languageOf(p.tenant.language_default, "he");
    const html = renderAdminAnnouncementHtml({
      language,
      schoolName: p.tenant.name as string,
      subject: p.subject,
      body: p.body,
      primaryColor: (p.tenant.primary_color as string | null) ?? "#2563eb",
      accentColor: (p.tenant.accent_color as string | null) ?? "#dc2626",
    });
    const replyTo = p.replyFor ? await paymentReplyTo(service, p.tenantId, p.replyFor, sender.replyTo) : sender.replyTo;
    const result = await sendHtmlEmail({ to: p.to, from: sender.from, replyTo, subject: p.subject, html });
    return { failure: null, externalId: result.id ?? null };
  } catch (err) {
    return { failure: err instanceof Error ? err.message : "Email delivery failed", externalId: null };
  }
}

/** Sends the email and logs it. Returns true when it was sent. */
export async function sendLoggedAnnouncement(service: SupabaseClient, p: LoggedAnnouncement): Promise<boolean> {
  const variables = { dunning_key: p.key, ...(p.variables ?? {}), subject: p.subject, body: p.body };
  const { failure, externalId } = await deliver(service, p);
  const status = failure ? "failed" : "sent";
  try {
    await service.from("notification_log").insert({
      tenant_id: p.tenantId,
      recipient_person_id: p.personId,
      recipient_email: p.to,
      channel: "email",
      template_name: p.templateName,
      variables,
      external_msg_id: externalId,
      status,
      failure_reason: failure,
      sent_at: status === "sent" ? new Date().toISOString() : null,
    });
  } catch {
    // The email itself went (or failed) already; a missing log row only loses the record.
  }
  return status === "sent";
}

/**
 * Sends it once ever per key, even from two runs at the same moment: the key is claimed first in
 * notification_log (its unique dunning_key index), then the email goes. A send that fails frees
 * the key (status failed), so a later run tells whoever wasn't told; a key already claimed is never
 * sent again. Throws only when it can't claim (so the caller tries again later).
 */
export async function sendLoggedAnnouncementOnce(
  service: SupabaseClient,
  p: LoggedAnnouncement,
): Promise<"sent" | "already" | "failed"> {
  const variables = { dunning_key: p.key, ...(p.variables ?? {}), subject: p.subject, body: p.body };
  const { data: claim, error: claimErr } = await service
    .from("notification_log")
    .insert({
      tenant_id: p.tenantId,
      recipient_person_id: p.personId,
      recipient_email: p.to,
      channel: "email",
      template_name: p.templateName,
      variables,
      status: "pending",
    })
    .select("id")
    .single();
  if (claimErr?.code === "23505") return "already";
  if (claimErr || !claim) throw new Error(`Could not claim the email: ${claimErr?.message ?? "no row"}`);
  const { failure, externalId } = await deliver(service, p);
  const { error: saveErr } = await service
    .from("notification_log")
    .update({
      status: failure ? "failed" : "sent",
      failure_reason: failure,
      external_msg_id: externalId,
      sent_at: failure ? null : new Date().toISOString(),
    })
    .eq("tenant_id", p.tenantId)
    .eq("id", (claim as { id: string }).id);
  // Left 'pending' it is never sent again: never twice, at worst not retried.
  if (saveErr) console.error("[announcement] could not save the outcome:", saveErr.message, p.templateName);
  return failure ? "failed" : "sent";
}
