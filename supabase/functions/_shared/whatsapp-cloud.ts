/**
 * Meta WhatsApp Cloud API: send a template message, and check that a webhook
 * really came from Meta.
 *
 * Secrets (Supabase edge function secrets, OpalSwift's one WhatsApp number):
 *   WHATSAPP_ACCESS_TOKEN     system user token (Business Settings > System users)
 *   WHATSAPP_PHONE_NUMBER_ID  the sending number's id (WhatsApp > API Setup)
 *   WHATSAPP_APP_SECRET       the Meta app's secret, signs webhooks
 *   WHATSAPP_VERIFY_TOKEN     any long random string, also typed into the
 *                             Meta app's webhook settings
 * Without the first two, sending is "not set up" and nothing is sent.
 *
 * Webhook signature: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256 of the raw
 * body, keyed with the app secret.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint
 */
import { timingSafeEqual } from "./edge-runtime/hmac.ts";
import {
  missingWhatsAppParams,
  WHATSAPP_GRAPH_BASE,
  whatsAppRecipient,
  whatsAppTemplateMessage,
  type WhatsAppTemplateKey,
} from "./email-dist/whatsapp.js";
import type { Language } from "./email-dist/i18n/languages.js";

export interface WhatsAppConfig {
  accessToken: string;
  phoneNumberId: string;
}

export function whatsAppConfig(): WhatsAppConfig | null {
  const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN")?.trim();
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")?.trim();
  if (!accessToken || !phoneNumberId) return null;
  return { accessToken, phoneNumberId };
}

export type WhatsAppSendResult =
  | { ok: true; messageId: string; to: string }
  | { ok: false; reason: string };

export async function sendWhatsAppTemplate(
  input: {
    phone: string | null | undefined;
    key: WhatsAppTemplateKey;
    language: Language;
    values: Record<string, unknown>;
  },
  deps: { config?: WhatsAppConfig | null; fetchFn?: typeof fetch } = {},
): Promise<WhatsAppSendResult> {
  const config = deps.config === undefined ? whatsAppConfig() : deps.config;
  if (!config) return { ok: false, reason: "WhatsApp is not set up" };

  const to = whatsAppRecipient(input.phone);
  if (!to) return { ok: false, reason: "No valid WhatsApp number" };

  const missing = missingWhatsAppParams(input.key, input.values);
  if (missing.length > 0) return { ok: false, reason: `Missing ${missing.join(", ")}` };

  const fetchFn = deps.fetchFn ?? fetch;
  const res = await fetchFn(`${WHATSAPP_GRAPH_BASE}/${config.phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(whatsAppTemplateMessage({ to, key: input.key, language: input.language, values: input.values })),
  });

  // deno-lint-ignore no-explicit-any
  const body: any = await res.json().catch(() => null);
  if (!res.ok) {
    const message = body?.error?.message ?? `WhatsApp send failed (${res.status})`;
    return { ok: false, reason: String(message).slice(0, 300) };
  }
  const messageId = body?.messages?.[0]?.id;
  if (typeof messageId !== "string") return { ok: false, reason: "WhatsApp gave no message id" };
  return { ok: true, messageId, to };
}

async function hmacSha256Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function isValidMetaSignature(
  appSecret: string,
  rawBody: string,
  header: string | null,
): Promise<boolean> {
  if (!header?.startsWith("sha256=")) return false;
  const expected = await hmacSha256Hex(appSecret, rawBody);
  return timingSafeEqual(header.slice("sha256=".length).toLowerCase(), expected);
}

/** The webhook set-up check: echo hub.challenge when the token matches. */
export function verifyWebhookSubscription(url: URL, verifyToken: string | undefined): Response {
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (verifyToken && mode === "subscribe" && token && challenge && timingSafeEqual(token, verifyToken)) {
    return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

export interface WhatsAppStatusUpdate {
  messageId: string;
  status: "sent" | "delivered" | "read" | "played" | "failed";
  failureReason: string | null;
}

export interface WhatsAppInboundText {
  from: string;
  text: string;
}

/** Statuses and inbound text messages from a webhook body. */
export function parseWhatsAppWebhook(payload: unknown): {
  statuses: WhatsAppStatusUpdate[];
  texts: WhatsAppInboundText[];
} {
  const statuses: WhatsAppStatusUpdate[] = [];
  const texts: WhatsAppInboundText[] = [];
  // deno-lint-ignore no-explicit-any
  const p = payload as any;
  if (p?.object !== "whatsapp_business_account" || !Array.isArray(p.entry)) return { statuses, texts };
  for (const entry of p.entry) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      if (change?.field !== "messages") continue;
      const value = change.value ?? {};
      for (const s of Array.isArray(value.statuses) ? value.statuses : []) {
        if (typeof s?.id !== "string") continue;
        if (!["sent", "delivered", "read", "played", "failed"].includes(s.status)) continue;
        const err = Array.isArray(s.errors) ? s.errors[0] : null;
        statuses.push({
          messageId: s.id,
          status: s.status,
          failureReason: err
            ? String(err.error_data?.details ?? err.title ?? err.code ?? "failed").slice(0, 300)
            : null,
        });
      }
      for (const m of Array.isArray(value.messages) ? value.messages : []) {
        if (m?.type === "text" && typeof m.from === "string" && typeof m.text?.body === "string") {
          texts.push({ from: m.from, text: m.text.body });
        }
      }
    }
  }
  return { statuses, texts };
}
