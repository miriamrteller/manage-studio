/**
 * Passing an emailed reply on to the studio's inbox (owner, 24 Dec 2026).
 *
 * A reply to a payment email (reply-<token>@) or an email to the studio's forwarding address
 * (payments-<studio>@) reaches OpalSwift, not the studio. The studio must still get every one
 * of them, whole: the client's text and every file, with Reply-To set to the client, so
 * pressing Reply answers the client. When a screenshot was saved, a line at the top says so,
 * with a button to confirm the payment.
 *
 * If the send fails, the reply is kept (email_reply_relays + bucket email-reply-relays) and
 * expire-scheduling-holds (every minute) tries again, waiting longer each time: try n waits
 * n² minutes, so 48 tries cover about a day and a half. It is deleted once passed on.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { sendHtmlEmail, type EmailAttachment } from "../email-client.ts";
import { resolveTenantSender, TENANT_SENDER_COLUMNS, type TenantSenderInput } from "../notification-from.ts";
import { escapeHtml } from "../email-dist/leadShare.js";
import { directionOf, languageOf, type Language } from "../email-dist/i18n/languages.js";
import { copyIn } from "../email-dist/i18n/copy.js";
import { plainAddress } from "../email-dist/emailReplies.js";

export const RELAY_BUCKET = "email-reply-relays";
/** Tries before a kept reply is given up (logged). */
export const RELAY_MAX_ATTEMPTS = 48;

/** What the line at the top of the passed-on email says. */
export type RelayNote =
  | { kind: "saved"; clientName: string; what: string; amount: string; otherAddress: boolean; confirmUrl: string }
  | { kind: "to_match"; matchUrl: string }
  | null;

export interface RelayPayload {
  fromEmail: string;
  fromName: string | null;
  subject: string;
  text: string;
  note: RelayNote;
  /** Files too big to pass on (names only). */
  dropped: string[];
  /** Files kept for a retry, in RELAY_BUCKET. */
  files?: Array<{ filename: string; contentType: string; path: string }>;
  /** Where it goes when not the studio's own inbox (a receipt copy: the address the studio chose). */
  to?: string | null;
}

/** Pure: the email the studio gets. */
export function buildRelayEmail(p: RelayPayload, language: Language): { subject: string; html: string; text: string } {
  const c = copyIn(language);
  const dir = directionOf(language);
  const lines: string[] = [];
  let banner = "";
  if (p.note?.kind === "saved") {
    const details = [p.note.amount, p.note.what].filter(Boolean).join(", ");
    const msg = c("email_reply.saved", { client: p.note.clientName, details }) +
      (p.note.otherAddress ? ` ${c("email_reply.other_address")}` : "");
    lines.push(msg, `${c("email_reply.confirm")}: ${p.note.confirmUrl}`);
    banner = `<p style="margin:0 0 10px;">${escapeHtml(msg)}</p>` +
      `<a href="${escapeHtml(p.note.confirmUrl)}" style="display:inline-block;background:#101418;color:#ffffff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold;">${escapeHtml(c("email_reply.confirm"))}</a>`;
  } else if (p.note?.kind === "to_match") {
    lines.push(c("email_reply.to_match"), `${c("email_reply.match")}: ${p.note.matchUrl}`);
    banner = `<p style="margin:0 0 10px;">${escapeHtml(c("email_reply.to_match"))}</p>` +
      `<a href="${escapeHtml(p.note.matchUrl)}" style="display:inline-block;background:#101418;color:#ffffff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold;">${escapeHtml(c("email_reply.match"))}</a>`;
  }
  const dropped = p.dropped.length ? c("email_reply.dropped", { names: p.dropped.join(", ") }) : "";
  if (dropped) lines.push(dropped);
  const from = p.fromName ? `${p.fromName} <${p.fromEmail}>` : p.fromEmail;
  lines.push("", `${from}:`, p.text, "", c("email_reply.reply_hint"));

  const html = `<!DOCTYPE html><html lang="${language}" dir="${dir}"><body style="margin:0;padding:16px;font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#101418;">` +
    (banner ? `<div style="background:#ffd84a;color:#101418;padding:14px 16px;border-radius:10px;margin:0 0 16px;">${banner}</div>` : "") +
    (dropped ? `<p style="margin:0 0 12px;color:#55606b;">${escapeHtml(dropped)}</p>` : "") +
    `<p style="margin:0 0 6px;color:#55606b;">${escapeHtml(from)}</p>` +
    `<div style="white-space:pre-wrap;">${escapeHtml(p.text)}</div>` +
    `<p style="margin:16px 0 0;color:#55606b;font-size:13px;">${escapeHtml(c("email_reply.reply_hint"))}</p>` +
    `</body></html>`;
  return { subject: p.subject || "—", html, text: lines.join("\n") };
}

async function loadTenant(service: SupabaseClient, tenantId: string) {
  const { data } = await service
    .from("tenants")
    .select(`id, name, language_default, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", tenantId)
    .maybeSingle();
  return data as Record<string, unknown> | null;
}

/** Sends the passed-on email. Throws when it can't be sent. */
async function sendRelay(service: SupabaseClient, tenantId: string, p: RelayPayload, files: EmailAttachment[]) {
  const tenant = await loadTenant(service, tenantId);
  if (!tenant) throw new Error("tenant_not_found");
  const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
  const language = languageOf(tenant.language_default, "he");
  const email = buildRelayEmail(p, language);
  const name = (p.fromName || p.fromEmail).replace(/["<>]/g, "").trim();
  // Throws on a refused send or a bounced recipient.
  await sendHtmlEmail({
    to: p.to?.trim() || sender.replyTo,
    from: `"${copyIn(language)("email_reply.via", { name })}" <${plainAddress(sender.from)}>`,
    replyTo: p.fromEmail,
    subject: email.subject,
    html: email.html,
    text: email.text,
    attachments: files,
    language,
  });
}

/**
 * Pass the reply on now; if that fails, keep it for the retry. Never throws.
 * "failed": neither worked, so the caller must report an error (the email worker then makes
 * the sender's server try again later).
 */
export async function relayToStudio(
  service: SupabaseClient,
  tenantId: string,
  messageId: string,
  p: RelayPayload,
  files: EmailAttachment[],
): Promise<"sent" | "kept" | "failed"> {
  try {
    await sendRelay(service, tenantId, p, files);
    return "sent";
  } catch (e) {
    console.error("[email-reply] passing on failed, kept for retry", String(e));
  }
  try {
    const id = crypto.randomUUID();
    const kept: NonNullable<RelayPayload["files"]> = [];
    for (const [i, f] of files.entries()) {
      const path = `${tenantId}/${id}/${i}`;
      const { error } = await service.storage.from(RELAY_BUCKET).upload(path, f.content, { contentType: f.contentType });
      if (error) throw new Error(error.message);
      kept.push({ filename: f.filename, contentType: f.contentType, path });
    }
    const { error } = await service.from("email_reply_relays").insert({
      id,
      tenant_id: tenantId,
      message_id: messageId,
      payload: { ...p, files: kept },
    });
    if (error && error.code !== "23505") throw new Error(error.message);
    return "kept";
  } catch (e) {
    console.error("[email-reply] keeping the reply failed", String(e));
    return "failed";
  }
}

/** Pure: whether a kept reply is due another try (try n waits n² minutes after it came). */
export function relayRetryDue(createdAt: string, attempts: number, now: Date): boolean {
  if (attempts >= RELAY_MAX_ATTEMPTS) return false;
  return now.getTime() - new Date(createdAt).getTime() >= attempts * attempts * 60_000;
}

/** Pass on the replies that couldn't be sent before. Returns how many went. */
export async function retryKeptRelays(service: SupabaseClient, now = new Date()): Promise<number> {
  const { data, error } = await service
    .from("email_reply_relays")
    .select("id, tenant_id, payload, attempts, created_at")
    .lt("attempts", RELAY_MAX_ATTEMPTS)
    .order("created_at")
    .limit(50);
  if (error) {
    console.error("[email-reply] load kept replies failed", error.message);
    return 0;
  }
  let sent = 0;
  for (const row of data ?? []) {
    if (!relayRetryDue(row.created_at as string, Number(row.attempts ?? 0), now)) continue;
    const p = row.payload as RelayPayload;
    const paths = (p.files ?? []).map((f) => f.path);
    try {
      const files: EmailAttachment[] = [];
      for (const f of p.files ?? []) {
        const { data: blob, error: dlError } = await service.storage.from(RELAY_BUCKET).download(f.path);
        if (dlError || !blob) throw new Error(dlError?.message ?? "missing_file");
        files.push({ filename: f.filename, contentType: f.contentType, content: new Uint8Array(await blob.arrayBuffer()) });
      }
      await sendRelay(service, row.tenant_id as string, p, files);
      if (paths.length) await service.storage.from(RELAY_BUCKET).remove(paths);
      await service.from("email_reply_relays").delete().eq("id", row.id);
      sent += 1;
    } catch (e) {
      const attempts = Number(row.attempts ?? 0) + 1;
      await service.from("email_reply_relays").update({ attempts }).eq("id", row.id);
      if (attempts >= RELAY_MAX_ATTEMPTS) {
        console.error("[email-reply] gave up passing on a kept reply", row.id, String(e));
      }
    }
  }
  return sent;
}
