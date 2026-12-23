import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  isValidMetaSignature,
  parseWhatsAppWebhook,
  sendWhatsAppTemplate,
  verifyWebhookSubscription,
} from "./whatsapp-cloud.ts";

async function sign(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return "sha256=" + [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.test("Meta signature: right secret passes, wrong body or missing header fails", async () => {
  const body = '{"object":"whatsapp_business_account"}';
  const header = await sign("app-secret", body);
  assertEquals(await isValidMetaSignature("app-secret", body, header), true);
  assertEquals(await isValidMetaSignature("app-secret", body + " ", header), false);
  assertEquals(await isValidMetaSignature("other", body, header), false);
  assertEquals(await isValidMetaSignature("app-secret", body, null), false);
});

Deno.test("webhook set-up check echoes the challenge only for the right token", async () => {
  const ok = verifyWebhookSubscription(new URL("https://x/f?hub.mode=subscribe&hub.verify_token=tok&hub.challenge=123"), "tok");
  assertEquals(ok.status, 200);
  assertEquals(await ok.text(), "123");
  assertEquals(verifyWebhookSubscription(new URL("https://x/f?hub.mode=subscribe&hub.verify_token=bad&hub.challenge=1"), "tok").status, 403);
  assertEquals(verifyWebhookSubscription(new URL("https://x/f?hub.mode=subscribe&hub.verify_token=tok&hub.challenge=1"), undefined).status, 403);
});

Deno.test("parses statuses and inbound text", () => {
  const out = parseWhatsAppWebhook({
    object: "whatsapp_business_account",
    entry: [{
      id: "1",
      changes: [{
        field: "messages",
        value: {
          statuses: [
            { id: "wamid.A", status: "delivered" },
            { id: "wamid.B", status: "failed", errors: [{ code: 131049, title: "t", error_data: { details: "not delivered" } }] },
            { id: "wamid.C", status: "weird" },
          ],
          messages: [{ from: "972501234567", type: "text", text: { body: "STOP" } }, { from: "1", type: "image" }],
        },
      }],
    }],
  });
  assertEquals(out.statuses, [
    { messageId: "wamid.A", status: "delivered", failureReason: null },
    { messageId: "wamid.B", status: "failed", failureReason: "not delivered" },
  ]);
  assertEquals(out.texts, [{ from: "972501234567", text: "STOP" }]);
  assertEquals(parseWhatsAppWebhook({ object: "page" }), { statuses: [], texts: [] });
});

Deno.test("send: not set up, bad number, missing values, success", async () => {
  const values = { name: "Dana", studio: "Bella", amount: "₪250", item: "January", link: "https://x/p" };
  assertEquals(await sendWhatsAppTemplate({ phone: "0501234567", key: "paymentReminder", language: "he", values }, { config: null }), { ok: false, reason: "WhatsApp is not set up" });
  const config = { accessToken: "t", phoneNumberId: "99" };
  assertEquals((await sendWhatsAppTemplate({ phone: "12", key: "paymentReminder", language: "he", values }, { config })).ok, false);
  assertEquals(await sendWhatsAppTemplate({ phone: "0501234567", key: "paymentReminder", language: "he", values: { ...values, link: "" } }, { config }), { ok: false, reason: "Missing link" });

  let sent: { url: string; body: unknown } | null = null;
  const fetchFn = ((url: string, init: RequestInit) => {
    sent = { url, body: JSON.parse(String(init.body)) };
    return Promise.resolve(new Response(JSON.stringify({ messages: [{ id: "wamid.X" }] }), { status: 200 }));
  }) as unknown as typeof fetch;
  const res = await sendWhatsAppTemplate({ phone: "050-123-4567", key: "paymentReminder", language: "he", values }, { config, fetchFn });
  assertEquals(res, { ok: true, messageId: "wamid.X", to: "972501234567" });
  // deno-lint-ignore no-explicit-any
  const s = sent as any;
  assertEquals(s.url, "https://graph.facebook.com/v23.0/99/messages");
  assertEquals(s.body.template.name, "opalswift_payment_reminder");
  assertEquals(s.body.template.language.code, "he");
  assertEquals(s.body.template.components[0].parameters[0], { type: "text", parameter_name: "name", text: "Dana" });
});
