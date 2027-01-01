/**
 * lead-email-ingest — Cloudflare Email Worker (phase 2b lead capture).
 *
 * Bound as the domain CATCH-ALL via Email Routing (self-onboard rule: one
 * platform-side route, zero per-tenant setup — docs/plans/
 * crm-lead-capture-channels.md). Only addresses matching leads-<subdomain>@
 * are captured. Any other address that has no Email Routing rule of its own
 * (a typo, or a new address like support@ before its rule exists) is forwarded
 * to FORWARD_UNROUTED_TO, so mail is never lost without a sign (23 Dec 2026:
 * support@ had no rule and every email to it vanished). Cloudflare forwards only
 * to verified destination addresses:
 * https://developers.cloudflare.com/email-service/api/route-emails/email-handler/
 * Parsing and capture happen here; all DB logic lives in
 * the crm-lead-ingest Supabase edge function, which also SENDS the studio a
 * "new lead" alert (no Email Routing forward — forwards need a click-verified
 * destination per studio, which would be a per-tenant onboarding task).
 *
 * Design rules:
 *  - Lead mail: NEVER reject/bounce the sender: capture failures are logged only. (Payment
 *    mail differs, see paymentEmail(): it is retried or refused, never dropped.)
 *  - The Message-ID travels as source_ref, making redeliveries idempotent.
 *
 * Payment screenshots (owner, 24 Dec 2026): reply-<token>@ (the private Reply-To of an email
 * that asks for money) and payments-<studio>@ (the studio's forwarding address) go to the
 * client-pay-direct function (action "email_in", same key), which passes replies on to the
 * studio's inbox and saves the screenshot. Unlike lead mail, a payment email that can't be
 * handled is never dropped: see paymentEmail(). Rules: packages/shared/src/emailReplies.ts.
 *
 * Receipt copies (owner, 26 Dec 2026): receipts-<token>@ is a studio's private address for
 * Takbull's copy of every receipt. Same route and key: client-pay-direct saves the PDF on its
 * payment (packages/shared/src/receiptCopies.ts).
 *
 * Config: CRM_INGEST_URL var, CRM_INGEST_SECRET secret, FORWARD_UNROUTED_TO secret
 * (the owner's inbox; kept out of the public code). See README.md.
 */

import PostalMime from "postal-mime";
import { parseInboundAddress } from "../../../packages/shared/src/emailReplies.ts";

interface Env {
  CRM_INGEST_URL: string;
  CRM_INGEST_SECRET: string;
  /** Verified destination for mail to any address without its own rule. */
  FORWARD_UNROUTED_TO?: string;
}

interface EmailMessageLike {
  readonly from: string;
  readonly to: string;
  readonly raw: ReadableStream;
  readonly headers: Headers;
  forward(rcptTo: string, headers?: Headers): Promise<void>;
  setReject(reason: string): void;
}

const ADDRESS_RE = /^leads-([a-z0-9-]+)@/i;

function htmlToText(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** Files passed on in one call: under the 25 MiB a sent email may carry, with room for base64. */
const MAX_FILES_BYTES = 15 * 1024 * 1024;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** The same project as CRM_INGEST_URL, function client-pay-direct. */
function payDirectUrl(env: Env): string {
  return env.CRM_INGEST_URL.replace(/\/crm-lead-ingest$/, "/client-pay-direct");
}

async function forwardUnrouted(message: EmailMessageLike, env: Env): Promise<void> {
  const to = env.FORWARD_UNROUTED_TO?.trim();
  if (!to) {
    console.error(`lead-email-ingest: no FORWARD_UNROUTED_TO, mail to ${message.to} is lost`);
    return;
  }
  try {
    await message.forward(to);
    console.log(`lead-email-ingest: forwarded unrouted address ${message.to}`);
  } catch (err) {
    console.error(`lead-email-ingest: forwarding mail to ${message.to} failed`, err);
  }
}

/**
 * A reply to a payment email, or a screenshot forwarded to the studio's payments address.
 *
 * Never lost (Cloudflare: an error thrown from the handler returns a temporary 4xx, so the
 * sender's server tries again later; setReject is a permanent 5xx the sender is told about):
 * https://developers.cloudflare.com/email-service/api/route-emails/email-handler/
 *   - handled: done.
 *   - the function failed or couldn't be reached: throw, so the mail comes again later.
 *   - an address the function doesn't know: forwarded like any unrouted address, or, with no
 *     forwarding address set, refused so the sender knows it didn't arrive.
 */
async function paymentEmail(message: EmailMessageLike, env: Env): Promise<void> {
  const raw = new Uint8Array(await new Response(message.raw).arrayBuffer());
  const parsed = await PostalMime.parse(raw);
  const text = parsed.text ?? (parsed.html ? htmlToText(parsed.html) : "");
  const files: Array<{ filename: string; contentType: string; base64: string }> = [];
  const dropped: string[] = [];
  let total = 0;
  for (const a of parsed.attachments ?? []) {
    const bytes = typeof a.content === "string"
      ? new TextEncoder().encode(a.content)
      : new Uint8Array(a.content as ArrayBuffer);
    const name = a.filename || "file";
    if (total + bytes.length > MAX_FILES_BYTES) {
      dropped.push(name);
      continue;
    }
    total += bytes.length;
    files.push({ filename: name, contentType: a.mimeType || "application/octet-stream", base64: bytesToBase64(bytes) });
  }
  const response = await fetch(payDirectUrl(env), {
    signal: AbortSignal.timeout(30_000), // No answer in time throws, as a failed call does (the email is not lost).
    method: "POST",
    headers: { Authorization: `Bearer ${env.CRM_INGEST_SECRET}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "email_in",
      to: message.to,
      message: {
        messageId: parsed.messageId ?? message.headers.get("Message-ID") ?? null,
        fromName: parsed.from?.name || null,
        fromEmail: parsed.from?.address ?? message.from,
        subject: parsed.subject ?? "",
        text,
      },
      files,
      dropped,
    }),
  });
  const result = (await response.json().catch(() => null)) as { unknown?: boolean; ok?: boolean } | null;
  if (response.ok && result?.ok) {
    console.log(`lead-email-ingest: payment email handled for ${message.to}`);
    return;
  }
  if (response.ok && result?.unknown) {
    if (env.FORWARD_UNROUTED_TO?.trim()) {
      await forwardUnrouted(message, env);
    } else {
      console.error(`lead-email-ingest: unknown payment address ${message.to}, refused`);
      message.setReject("This address is not in use. Please reply to the studio's own email address.");
    }
    return;
  }
  // Temporary: the sender's server tries again later.
  throw new Error(`lead-email-ingest: payment email not handled (${response.status}) for ${message.to}`);
}

export default {
  async email(message: EmailMessageLike, env: Env): Promise<void> {
    if (parseInboundAddress(message.to)) {
      await paymentEmail(message, env);
      return;
    }

    const match = message.to.match(ADDRESS_RE);
    const subdomain = match ? match[1].toLowerCase() : null;

    if (!subdomain) {
      // Catch-all sees every unrouted address on the domain. Pass it on rather than lose it.
      await forwardUnrouted(message, env);
      return;
    }

    try {
      const parsed = await PostalMime.parse(message.raw);
      const text = parsed.text ?? (parsed.html ? htmlToText(parsed.html) : null);
      const messageId =
        parsed.messageId ?? message.headers.get("Message-ID") ??
        `no-message-id:${message.from}:${Date.now()}`;

      const response = await fetch(env.CRM_INGEST_URL, {
        signal: AbortSignal.timeout(30_000), // No answer in time throws, as a failed call does (the email is not lost).
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.CRM_INGEST_SECRET}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tenantSubdomain: subdomain,
          message: {
            messageId,
            fromName: parsed.from?.name || null,
            fromEmail: parsed.from?.address ?? message.from ?? null,
            subject: parsed.subject ?? null,
            text,
            receivedAt: new Date().toISOString(),
          },
        }),
      });

      if (!response.ok) {
        console.error(
          `lead-email-ingest: ingest returned ${response.status} for ${message.to}`,
          await response.text().catch(() => ""),
        );
      } else {
        console.log(
          `lead-email-ingest: captured for ${subdomain}`,
          await response.text().catch(() => ""),
        );
      }
    } catch (err) {
      console.error("lead-email-ingest: capture failed", err);
    }
  },
};
