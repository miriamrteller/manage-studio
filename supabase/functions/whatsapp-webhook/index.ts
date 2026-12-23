import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { isStopMessage } from "../_shared/twilio-signature.ts";
import {
  isValidMetaSignature,
  parseWhatsAppWebhook,
  verifyWebhookSubscription,
  whatsAppConfig,
} from "../_shared/whatsapp-cloud.ts";
import { WHATSAPP_GRAPH_BASE } from "../_shared/email-dist/whatsapp.js";

/**
 * whatsapp-webhook — PUBLIC webhook for OpalSwift's WhatsApp number
 * (Meta app > WhatsApp > Configuration > Callback URL, field "messages").
 *
 * GET:  Meta's set-up check (hub.verify_token must equal WHATSAPP_VERIFY_TOKEN).
 * POST: signed by Meta (X-Hub-Signature-256 with WHATSAPP_APP_SECRET).
 *   - Delivery statuses update notification_log (by the WhatsApp message id).
 *   - A reply of STOP / הסר turns WhatsApp messages off for that number in
 *     every studio (the number is shared), and confirms by reply.
 * Meta retries for up to 7 days, so every step is safe to repeat.
 */

const STOP_REPLY =
  "הודעות הוואטסאפ הופסקו. אפשר להפעיל אותן שוב דרך הסטודיו. / WhatsApp messages are now off. You can turn them back on with the studio.";

Deno.serve(withMonitoring("whatsapp-webhook", async (req) => {
  const url = new URL(req.url);
  if (req.method === "GET") {
    return verifyWebhookSubscription(url, Deno.env.get("WHATSAPP_VERIFY_TOKEN")?.trim());
  }
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const appSecret = Deno.env.get("WHATSAPP_APP_SECRET")?.trim();
  if (!appSecret) {
    console.error("whatsapp-webhook: WHATSAPP_APP_SECRET not set");
    return new Response("Not configured", { status: 503 });
  }

  const raw = await req.text();
  if (!(await isValidMetaSignature(appSecret, raw, req.headers.get("x-hub-signature-256")))) {
    return new Response("Invalid signature", { status: 403 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  const { statuses, texts } = parseWhatsAppWebhook(payload);
  const service = createServiceClient();

  for (const s of statuses) {
    // notification_log has no 'played'; a played voice note was listened to, so 'read'.
    const status = s.status === "played" ? "read" : s.status;
    const update: Record<string, unknown> = { status };
    if (s.failureReason) update.failure_reason = s.failureReason;
    let query = service
      .from("notification_log")
      .update(update)
      .eq("channel", "whatsapp")
      .eq("external_msg_id", s.messageId);
    // Statuses can arrive out of order: never step back from read or failed.
    if (status !== "failed") query = query.not("status", "in", "(read,failed)");
    const { error } = await query;
    if (error) {
      console.error("whatsapp-webhook: status update failed", error.message);
      return new Response("Could not record", { status: 500 });
    }
  }

  for (const t of texts) {
    if (!isStopMessage(t.text)) continue;
    const { data: contacts, error } = await service.rpc("find_contacts_by_phone", { p_phone: t.from });
    if (error) {
      console.error("whatsapp-webhook: lookup failed", error.message);
      return new Response("Lookup failed", { status: 500 });
    }
    const people = ((contacts ?? []) as Array<{ tenant_id: string; person_id: string | null; lead_id: string | null }>);
    const personIds = people.map((c) => c.person_id).filter((id): id is string => !!id);
    if (personIds.length > 0) {
      const { error: prefError } = await service
        .from("contact_preferences")
        .update({ whatsapp_opted_in: false })
        .in("person_id", personIds);
      if (prefError) {
        console.error("whatsapp-webhook: opt-out failed", prefError.message);
        return new Response("Could not record", { status: 500 });
      }
    }
    const rows = people.map((c) => ({
      tenant_id: c.tenant_id,
      person_id: c.person_id,
      lead_id: c.lead_id,
      kind: "marketing_whatsapp",
      granted: false,
      wording: `Replied "${t.text.trim().slice(0, 40)}" to a WhatsApp message.`,
      source: "sms_reply",
    }));
    if (rows.length > 0) {
      const { error: insertError } = await service.from("consent_records").insert(rows);
      if (insertError) console.error("whatsapp-webhook: consent insert failed", insertError.message);
      const leadIds = rows.map((r) => r.lead_id).filter((id): id is string => !!id);
      if (leadIds.length > 0) {
        await service.from("leads").update({ marketing_consent: false }).in("id", leadIds);
      }
    }
    await replyText(t.from, STOP_REPLY);
  }

  return new Response("OK", { status: 200 });
}));

/** A plain reply inside the chat the person just opened (no template needed). */
async function replyText(to: string, body: string): Promise<void> {
  const config = whatsAppConfig();
  if (!config) return;
  try {
    const res = await fetch(`${WHATSAPP_GRAPH_BASE}/${config.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { body } }),
    });
    if (!res.ok) console.error("whatsapp-webhook: reply failed", res.status);
  } catch (e) {
    console.error("whatsapp-webhook: reply failed", e instanceof Error ? e.message : e);
  }
}
