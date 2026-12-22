/**
 * Claim → send → complete for one automatic email. The claim
 * (claim_automatic_email RPC) is what makes a cron overlap or a double-click
 * send at most once; it also returns NULL when the tenant switched the email off.
 */
import { type EmailAttachment, sendHtmlEmail } from "../email-client.ts";
import { resolveTenantSender, type TenantSenderInput } from "../notification-from.ts";
import type { PhotographerEmailKey } from "../photographer-email-shells/generated.ts";
import { renderPhotographerEmail } from "./render.ts";
import { languageOf, type Language } from "../email-dist/i18n/languages.js";

/** Structural client type (see rate-limit.ts for why not SupabaseClient). */
export interface RpcClient {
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
  /** Link the review request email opens; NULL = no review request. */
  review_url?: string | null;
}

export const AUTOMATIC_EMAIL_TENANT_COLUMNS =
  "id, name, language_default, primary_color, accent_color, skin, review_url, subdomain, custom_domain, contact_email, from_email, from_email_verified_at";

export type AutomaticEmailOutcome = "sent" | "skipped" | "failed";

export async function sendAutomaticEmail(
  client: RpcClient,
  input: {
    tenant: AutomaticEmailTenant;
    key: PhotographerEmailKey;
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

  try {
    const sender = resolveTenantSender(input.tenant);
    const { html, subject } = renderPhotographerEmail({
      key: input.key,
      language: input.language ?? languageOf(input.tenant.language_default),
      schoolName: input.tenant.name,
      primaryColor: input.tenant.primary_color ?? "#2563eb",
      accentColor: input.tenant.accent_color ?? "#dc2626",
      variables: input.variables,
      vertical: input.tenant.skin ?? null,
    });
    const result = await send({
      to: input.to,
      from: sender.from,
      replyTo: sender.replyTo,
      subject,
      html,
      attachments: input.attachments,
    });
    if (typeof logId === "string") {
      await client.rpc("complete_automatic_email", {
        p_log_id: logId, p_status: "sent", p_failure_reason: null, p_external_msg_id: result.id,
      });
    }
    return "sent";
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown error";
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
