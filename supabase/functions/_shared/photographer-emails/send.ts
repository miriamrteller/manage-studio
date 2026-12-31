/**
 * Claim → send → complete for one automatic email. The claim
 * (claim_automatic_email RPC) is what makes a cron overlap or a double-click
 * send at most once; it also returns NULL when the tenant switched the email off.
 */
import { studioWordsOf } from "../email-dist/config/studio-words.js";
import { type EmailAttachment, sendHtmlEmail } from "../email-client.ts";
import { resolveTenantSender, type TenantSenderInput } from "../notification-from.ts";
import type { PhotographerEmailKey } from "../photographer-email-shells/generated.ts";
import { renderPhotographerEmail } from "./render.ts";
import { languageOf, type Language } from "../email-dist/i18n/languages.js";
import { applyOwnWordsAfterGreeting } from "../own-email-words.ts";
import { ownWordsFor } from "../email-dist/emailTexts.js";
import { type HistoryClient, recordSentEmail } from "../sent-email-history.ts";

/**
 * Automatic project emails whose words the studio can change (Notifications > Automatic
 * emails > Edit words, owner 23 Dec 2026). Dates, place, links and buttons stay locked.
 * gallery_ready takes them as its own message (hourly-gallery-email.ts), not here.
 */
const STUDIO_WORDED_EMAILS = ["shoot_reminder", "shoot_thank_you", "review_request", "booking_confirmed"] as const;

/** The studio's saved words for one of its automatic project emails, or undefined (our wording stays). */
export function savedAutomaticWords(
  tenant: Pick<AutomaticEmailTenant, "email_texts">,
  key: string,
  language: Language,
): { message: string; signoff: string } | undefined {
  if (!(STUDIO_WORDED_EMAILS as readonly string[]).includes(key)) return undefined;
  const own = ownWordsFor(tenant.email_texts, key as (typeof STUDIO_WORDED_EMAILS)[number], language);
  return own.message || own.signoff ? own : undefined;
}

/** Automatic emails that are claimed under their own key but drawn with another email's shell. */
export type ExtraAutomaticEmailKey = "appointment_reminder" | "quote_nudge";

/**
 * Structural client type (see rate-limit.ts for why not SupabaseClient). `from` writes the
 * email's row in Notifications › History (#1318).
 */
export interface RpcClient extends HistoryClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export interface AutomaticEmailTenant extends TenantSenderInput {
  id: string;
  name: string;
  language_default: string | null;
  primary_color: string | null;
  accent_color: string | null;
  /** The studio's skin (vertical): photographers keep their own email wording. */
  skin?: string | null;
  /** The studio's other wording; labels.words is what it calls its work (studioWordsOf). */
  labels?: unknown;
  /** Link the review request email opens; NULL = no review request. */
  review_url?: string | null;
  /** The studio's own words for its emails (emailTexts). */
  email_texts?: unknown;
}

export const AUTOMATIC_EMAIL_TENANT_COLUMNS =
  "id, name, language_default, primary_color, accent_color, skin, labels, review_url, email_texts, subdomain, custom_domain, contact_email, from_email, from_email_verified_at";

export type AutomaticEmailOutcome = "sent" | "skipped" | "failed";

export async function sendAutomaticEmail(
  client: RpcClient,
  input: {
    tenant: AutomaticEmailTenant;
    /** The email's key: its switch and its once-only claim. */
    key: PhotographerEmailKey | ExtraAutomaticEmailKey;
    /** The shell it is drawn with, when that is another email's (default: key). */
    template?: PhotographerEmailKey;
    /** Replaces the shell's subject. */
    subject?: string;
    /**
     * Words in place of the paragraph after the greeting, and a sign-off under the main
     * content (the studio's own from emailTexts, or our standard words). Everything else stays.
     */
    words?: { message?: string | null; signoff?: string | null };
    quoteId?: string | null;
    engagementId?: string | null;
    to: string;
    variables: Record<string, string>;
    /** Delivered on transports that take attachments (see email-client.ts). */
    attachments?: EmailAttachment[];
    /**
     * The studio pressed a button to send it (e.g. "Send gallery"): send even when it was
     * sent before or the automatic email is switched off. The claim still runs, so the
     * hourly job never sends it a second time.
     */
    force?: boolean;
    /** The language to write in. Client emails pass the client's (resolveEmailLanguage). Default: the studio's. */
    language?: Language;
  },
  /** Transport override for tests; production uses sendHtmlEmail. */
  send: typeof sendHtmlEmail = sendHtmlEmail,
): Promise<AutomaticEmailOutcome> {
  const { data: logId, error: claimError } = await client.rpc("claim_automatic_email", {
    p_tenant_id: input.tenant.id,
    p_email_key: input.key,
    p_quote_id: input.quoteId ?? null,
    p_engagement_id: input.engagementId ?? null,
    p_recipient_email: input.to,
  });
  if (claimError) throw new Error(`claim_automatic_email: ${claimError.message}`);
  if (typeof logId !== "string" && !input.force) return "skipped";

  // The studio's History shows every automatic email once: the claimed send, or a forced one.
  let subject = input.subject?.trim() || "";
  const history = (status: "sent" | "failed", extra: { externalId?: string | null; failureReason?: string | null }) =>
    recordSentEmail(client, {
      tenantId: input.tenant.id,
      to: input.to,
      templateName: input.key,
      subject,
      status,
      ...extra,
      variables: {
        ...(input.quoteId ? { quote_id: input.quoteId } : {}),
        ...(input.engagementId ? { engagement_id: input.engagementId } : {}),
      },
    });
  try {
    const sender = resolveTenantSender(input.tenant);
    const template = input.template ?? (input.key as PhotographerEmailKey);
    const language = input.language ?? languageOf(input.tenant.language_default);
    const rendered = renderPhotographerEmail({
      key: template,
      language,
      schoolName: input.tenant.name,
      primaryColor: input.tenant.primary_color ?? "#2563eb",
      accentColor: input.tenant.accent_color ?? "#dc2626",
      variables: input.variables,
      vertical: input.tenant.skin ?? null,
      studioWords: studioWordsOf(input.tenant),
    });
    // Words passed in win; otherwise the words the studio saved for this email, else our own.
    const words = input.words ?? savedAutomaticWords(input.tenant, input.key, language);
    const html = words ? applyOwnWordsAfterGreeting(rendered.html, words) : rendered.html;
    subject = subject || rendered.subject;
    const result = await send({
      to: input.to,
      from: sender.from,
      replyTo: sender.replyTo,
      subject,
      html,
      attachments: input.attachments,
    });
    await history("sent", { externalId: result.id });
    if (typeof logId === "string") {
      await client.rpc("complete_automatic_email", {
        p_log_id: logId, p_status: "sent", p_failure_reason: null, p_external_msg_id: result.id,
      });
    }
    return "sent";
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown error";
    await history("failed", { failureReason: reason });
    if (typeof logId === "string") {
      await client.rpc("complete_automatic_email", {
        p_log_id: logId, p_status: "failed", p_failure_reason: reason, p_external_msg_id: null,
      });
    } else {
      console.error("[photographer-emails] forced send failed:", reason);
    }
    return "failed";
  }
}
