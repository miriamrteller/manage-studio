/**
 * Cloudflare Email Sending client.
 *
 * Replaces the Resend client. Both domains already live on Cloudflare — DNS and
 * inbound Email Routing — so outbound here consolidates the whole email path,
 * and `wrangler email sending enable <domain>` onboards a domain AND writes its
 * DNS, which is what makes per-tenant branded senders a one-command job rather
 * than a manual DKIM chore per studio.
 *
 * This runs in Supabase Edge Functions (Deno), NOT in a Cloudflare Worker, so it
 * uses the REST API rather than the `send_email` binding.
 *
 * The REST field names differ from the Workers binding in ways that fail
 * silently if you assume:
 *   from     → { address, name }   (Workers uses `email`)
 *   reply_to → snake_case          (Workers uses `replyTo`)
 *
 * The sending domain must be onboarded first:
 *   npx wrangler email sending enable opalswift.com
 * Sending from an un-onboarded domain returns "Sender domain not verified".
 */
import { getEnv } from "./edge-runtime/env.ts";
import { type HistoryClient, recordSentEmail } from "./sent-email-history.ts";
import { emailLanguageOf, withPoweredByHtml, withPoweredByText } from "./email-dist/poweredBy.js";
import type { Language } from "./email-dist/i18n/languages.js";

/** A file to attach. Both transports send it (the reply relay depends on that). */
export interface EmailAttachment {
  filename: string;
  content: Uint8Array;
  contentType: string;
}

export interface SendEmailResult {
  /**
   * Cloudflare returns no provider-side message id — it reports per-recipient
   * delivery instead. Kept in the shape so callers that persist
   * notification_log.external_msg_id keep compiling; it is always null.
   * The delivery arrays below are the useful signal.
   */
  id: string | null;
  delivered: string[];
  queued: string[];
  permanentBounces: string[];
}

/**
 * Minimal HTML→text fallback for the plain-text part.
 *
 * Cloudflare's deliverability guidance is explicit that a message with no text
 * part scores worse with spam filters, and some clients show nothing at all.
 * The Resend client never sent one — this closes that gap without pulling in a
 * converter, since our templates are simple generated markup.
 */
function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h[1-6]|li)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .trim();
}

/** Split "Name <addr@host>" into Cloudflare's object form. */
function parseAddress(value: string): { address: string; name?: string } {
  const m = value.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (m && m[2]) {
    const name = m[1].replace(/^["']|["']$/g, "").trim();
    return name ? { address: m[2].trim(), name } : { address: m[2].trim() };
  }
  return { address: value.trim() };
}

/**
 * Resend transport (fallback). Same result shape as the Cloudflare path so
 * callers are transport-agnostic; Resend does return a message id.
 */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** No answer came, so nobody knows whether the email went: never send it again by itself. */
export class EmailResultUnknownError extends Error {}
/** The address takes no email: sending again won't help. */
export class EmailBouncedError extends Error {}

/** Asks the email provider to send. No answer in 20 seconds, or an error on its side, says nothing. */
async function askProvider(url: string, apiKey: string, body: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new EmailResultUnknownError(`Email provider gave no answer: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (response.status >= 500) throw new EmailResultUnknownError(`Email provider error: HTTP ${response.status}`);
  return response;
}

async function sendViaResend(
  apiKey: string,
  options: {
    to: string;
    from: string;
    subject: string;
    html: string;
    replyTo?: string;
    text?: string;
    attachments?: EmailAttachment[];
  },
): Promise<SendEmailResult> {
  const body: Record<string, unknown> = {
    from: options.from,
    to: [options.to],
    subject: options.subject,
    html: options.html,
    text: options.text ?? htmlToText(options.html),
  };
  if (options.replyTo) body.reply_to = options.replyTo;
  if (options.attachments?.length) {
    body.attachments = options.attachments.map((a) => ({
      filename: a.filename,
      content: bytesToBase64(a.content),
      content_type: a.contentType,
    }));
  }

  const response = await askProvider("https://api.resend.com/emails", apiKey, body);
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      `Resend send failed — HTTP ${response.status}: ${data?.message ?? data?.name ?? "unknown"}`,
    );
  }
  return {
    id: typeof data?.id === "string" ? data.id : null,
    delivered: [options.to],
    queued: [],
    permanentBounces: [],
  };
}

/**
 * Every email OpalSwift sends ends with "Powered by OpalSwift", the logo and a link to
 * opalswift.com (owner, 23 Dec 2026), under the studio's own footer, in the email's language,
 * in both the HTML and the plain-text part. Added here, where every email leaves, so no email
 * can miss it (guard: apps/web/src/__tests__/powered-by-guard.test.ts).
 */
export function withPoweredBy<T extends { html: string; text?: string; language?: Language }>(
  options: T,
): T & { html: string; text: string } {
  const language = options.language ?? emailLanguageOf(options.html);
  return {
    ...options,
    html: withPoweredByHtml(options.html, language),
    text: withPoweredByText(options.text ?? htmlToText(options.html), language),
  };
}

/**
 * An email never comes from the address it goes to. OpalSwift's own studio sends and receives at
 * one address, and Gmail files a message from yourself under Sent, already read, so its alerts
 * were easy to miss. Those come from OpalSwift's no-reply address instead.
 */
export function notFromItself<T extends { to: string; from: string; replyTo?: string }>(options: T): T {
  if (parseAddress(options.from).address.toLowerCase() !== parseAddress(options.to).address.toLowerCase()) return options;
  const platform = getEnv("NOTIFICATION_FROM_EMAIL")?.trim();
  return platform ? { ...options, from: platform, replyTo: options.replyTo ?? options.from } : options;
}

/** Which transport sendHtmlEmail() will pick with the current environment. */
export function resolveEmailTransport(): "cloudflare" | "resend" | "none" {
  const transport = (getEnv("EMAIL_TRANSPORT") ?? "").trim().toLowerCase();
  const cloudflareReady = Boolean(getEnv("CLOUDFLARE_ACCOUNT_ID")?.trim() && getEnv("CLOUDFLARE_EMAIL_API_TOKEN")?.trim());
  const resendReady = Boolean(getEnv("RESEND_API_KEY")?.trim());
  if (transport === "cloudflare") return "cloudflare";
  if (transport === "resend") return resendReady ? "resend" : "none";
  if (cloudflareReady) return "cloudflare";
  return resendReady ? "resend" : "none";
}

/** True when the active transport delivers `attachments` (Resend only). */
export function supportsAttachments(): boolean {
  return resolveEmailTransport() === "resend";
}

/**
 * Where an email to a client goes in the studio's Notifications › History (#1318). Every email a
 * studio's client gets passes this (email-history-guard.test.ts); it is written once, sent or
 * failed, and a refused row never stops the email.
 */
export interface EmailHistory {
  client: HistoryClient;
  tenantId: string;
  /** Its key in History (loggedEmailNameKey). */
  loggedAs: string;
  personId?: string | null;
  /** Ids only, never names or contact details. */
  variables?: Record<string, unknown>;
}

type HtmlEmailOptions = Parameters<typeof deliverHtmlEmail>[0] & { history?: EmailHistory };

export async function sendHtmlEmail(options: HtmlEmailOptions): Promise<SendEmailResult> {
  const { history, ...email } = options;
  if (!history) return deliverHtmlEmail(email);
  const row = {
    tenantId: history.tenantId,
    to: email.to,
    templateName: history.loggedAs,
    subject: email.subject,
    personId: history.personId ?? null,
    variables: history.variables,
  };
  try {
    const result = await deliverHtmlEmail(email);
    await recordSentEmail(history.client, { ...row, status: "sent", externalId: result.id });
    return result;
  } catch (err) {
    await recordSentEmail(history.client, {
      ...row,
      status: "failed",
      failureReason: err instanceof Error ? err.message : "Email delivery failed",
    });
    throw err;
  }
}

async function deliverHtmlEmail(options: {
  to: string;
  from: string;
  subject: string;
  html: string;
  /** Studio's real inbox — see _shared/notification-from.ts. */
  replyTo?: string;
  /** Override the derived plain-text part. */
  text?: string;
  /**
   * Attachments are sent on both transports (Cloudflare REST takes base64
   * `attachments` since 24 Dec 2026). supportsAttachments() still says Resend
   * only, so the contract email keeps its download link as before.
   */
  attachments?: EmailAttachment[];
  /** The email's language, for the "Powered by OpalSwift" line. Read from its <html lang/dir> when left out. */
  language?: Language;
}): Promise<SendEmailResult> {
  options = notFromItself(withPoweredBy(options));
  // Transport selection. Both pipes stay wired; EMAIL_TRANSPORT flips between
  // them without touching credentials:
  //   resend      — force Resend (launch: free tier, opalswift.com verified
  //                 in Resend, tenants send as <subdomain>@opalswift.com)
  //   cloudflare  — force Cloudflare Email Sending (requires Workers Paid;
  //                 the scale path, unlocks per-tenant branded domains)
  //   unset       — prefer Cloudflare when its two variables are set, else
  //                 fall back to Resend (pre-switch behaviour, unchanged)
  const transport = (getEnv("EMAIL_TRANSPORT") ?? "").trim().toLowerCase();
  const accountId = getEnv("CLOUDFLARE_ACCOUNT_ID")?.trim();
  const apiToken = getEnv("CLOUDFLARE_EMAIL_API_TOKEN")?.trim();
  const resendKey = getEnv("RESEND_API_KEY")?.trim();

  const useCloudflare = transport === "cloudflare"
    ? true
    : transport === "resend"
    ? false
    : Boolean(accountId && apiToken);

  if (!useCloudflare) {
    if (resendKey) {
      return sendViaResend(resendKey, options);
    }
    throw new Error(
      transport === "resend"
        ? "EMAIL_TRANSPORT=resend but RESEND_API_KEY is not set."
        : "Email transport not configured — set CLOUDFLARE_ACCOUNT_ID + " +
          "CLOUDFLARE_EMAIL_API_TOKEN, or RESEND_API_KEY.",
    );
  }
  if (!accountId || !apiToken) {
    throw new Error(
      "EMAIL_TRANSPORT=cloudflare but CLOUDFLARE_ACCOUNT_ID / " +
        "CLOUDFLARE_EMAIL_API_TOKEN are not set.",
    );
  }

  const body: Record<string, unknown> = {
    to: options.to,
    from: parseAddress(options.from),
    subject: options.subject,
    html: options.html,
    text: options.text ?? htmlToText(options.html),
  };
  if (options.replyTo) body.reply_to = parseAddress(options.replyTo);
  // Base64 content, filename, type, disposition; 25 MiB in all:
  // https://developers.cloudflare.com/email-service/api/send-emails/rest-api/
  if (options.attachments?.length) {
    body.attachments = options.attachments.map((a) => ({
      content: bytesToBase64(a.content),
      filename: a.filename,
      type: a.contentType,
      disposition: "attachment",
    }));
  }

  const response = await askProvider(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/email/sending/send`,
    apiToken,
    body,
  );

  const data = await response.json().catch(() => null);

  if (!response.ok || data?.success === false) {
    const detail = Array.isArray(data?.errors) && data.errors.length
      ? data.errors.map((e: { code?: number; message?: string }) =>
        `${e.code ?? "?"}: ${e.message ?? "unknown"}`
      ).join("; ")
      : `HTTP ${response.status}`;
    // 400/401 will never succeed on retry; 429/500 are worth retrying upstream.
    throw new Error(`Cloudflare Email send failed — ${detail}`);
  }

  const result = data?.result ?? {};
  const permanentBounces: string[] = result.permanent_bounces ?? [];

  if (permanentBounces.length > 0) {
    throw new EmailBouncedError(
      `Cloudflare Email permanently bounced: ${permanentBounces.join(", ")}`,
    );
  }

  return {
    id: null,
    delivered: result.delivered ?? [],
    queued: result.queued ?? [],
    permanentBounces,
  };
}
