/**
 * accept-quote — PUBLIC endpoint behind /quote/:token "Accept".
 *
 * The quote's 256-bit public token is the credential (no JWT). All state
 * changes happen in ONE database transaction inside accept_quote()
 * (20261030000300_quotes.sql): lead → job (Thread A), job_status 'booked', deposit +
 * balance payment requests. That RPC is service-role only, which is why this
 * function exists; it also sends the booking confirmation afterwards.
 *
 * Idempotent: a repeat call (double-click, retry) replays the stored result.
 * The confirmation email is claimed through automatic_email_log, so it goes
 * out once — and a failed first send is retried by the next click.
 *
 * Next steps (no waiting for the photographer): the response carries
 * contractSignPath (when the tenant has an active contract template and the
 * contract is unsigned) and depositPayPath (while the deposit is unpaid). The
 * same links go into the booking confirmation, sign first, then pay. A replay
 * returns them again (a fresh, equivalent signing token; nothing is written).
 */
import { z } from "npm:zod@4.6.7";
import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { tenantBaseUrl } from "../_shared/tenant-url.ts";
import { clientSignInUrlFor } from "../_shared/client-login.ts";
import { EMAIL_TEMPLATE_NAMES, getEmailStrings } from "../_shared/email-dist/i18n/email.js";
import {
  AUTOMATIC_EMAIL_TENANT_COLUMNS,
  type AutomaticEmailTenant,
  sendAutomaticEmail,
} from "../_shared/photographer-emails/send.ts";
import { type AcceptQuoteResult, bookingConfirmedVariables } from "../_shared/photographer-emails/variables.ts";
import { loadJobContractContext } from "../_shared/job-contract.ts";
import {
  hasActiveContractTemplate,
  JOB_CONTRACT_EMAIL_LINK_TTL_SECONDS,
  mintJobContractSignLink,
} from "../_shared/jobs/contract-sign-link.ts";
import {
  type NextStepRequest,
  type QuoteNextSteps,
  resolveQuoteNextSteps,
} from "../_shared/jobs/booking-next-steps.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { resolveEmailLanguage } from "../_shared/resolve-email-language.ts";
import { languageOf, type Language } from "../_shared/email-dist/i18n/languages.js";

const payloadSchema = z.object({
  token: z.string().regex(/^[0-9a-f]{64}$/),
  tenantId: z.string().guid(),
  selectedLineIds: z.array(z.string().guid()).max(100).default([]),
});

Deno.serve(withMonitoring("accept-quote", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  let payload: z.infer<typeof payloadSchema>;
  try {
    payload = payloadSchema.parse(await req.json());
  } catch {
    return jsonResponse({ ok: false, code: "invalid_request" }, 400);
  }

  const service = createServiceClient();
  const { data, error } = await service.rpc("accept_quote", {
    p_token: payload.token,
    p_tenant_id: payload.tenantId,
    p_selected_line_ids: payload.selectedLineIds,
  });
  if (error) {
    console.error("[accept-quote] accept_quote failed:", error.message);
    return jsonResponse({ ok: false, code: "server_error" }, 500);
  }

  const result = data as AcceptQuoteResult;
  if (!result.ok) {
    return jsonResponse({ ok: false, code: result.code ?? "not_open" }, 409);
  }

  const { data: tenant, error: tenantError } = await service
    .from("tenants")
    .select(AUTOMATIC_EMAIL_TENANT_COLUMNS)
    .eq("id", payload.tenantId)
    .single();
  const t = tenantError || !tenant ? null : (tenant as unknown as AutomaticEmailTenant);

  let nextSteps: QuoteNextSteps = {};
  try {
    nextSteps = await loadNextSteps(service, payload.tenantId, t, result);
  } catch (linkError) {
    // The booking stands; the client still gets the email / portal.
    console.error("[accept-quote] next-step links failed:", linkError);
  }

  try {
    if (!t) throw new Error(`tenant lookup: ${tenantError?.message ?? "not found"}`);
    await sendBookingConfirmation(service, payload, result, t, nextSteps);
  } catch (emailError) {
    // The booking stands; the next click (or support) can resend.
    console.error("[accept-quote] booking confirmation failed:", emailError);
  }

  return jsonResponse({
    ok: true,
    already_accepted: Boolean(result.already_accepted),
    total_minor: result.total_minor,
    deposit_minor: result.deposit_minor,
    balance_minor: result.balance_minor,
    currency: result.currency,
    shoot_date: result.shoot_date,
    balance_due_date: result.balance_due_date,
    // Contract wanted but no signing link (e.g. no template yet): the admin sends it.
    contract_to_follow: Boolean(result.send_contract) && !nextSteps.contractSignPath,
    ...nextSteps,
  });
}));

async function loadNextSteps(
  service: ReturnType<typeof createServiceClient>,
  tenantId: string,
  tenant: AutomaticEmailTenant | null,
  result: AcceptQuoteResult,
): Promise<QuoteNextSteps> {
  const language = languageOf(tenant?.language_default);
  return await resolveQuoteNextSteps({
    loadJob: (engagementId) => loadJobContractContext(service, { tenantId, engagementId, language }),
    hasActiveTemplate: () => hasActiveContractTemplate(service, tenantId),
    loadRequests: async (engagementId) => {
      const { data, error } = await service
        .from("job_payment_requests")
        .select("id, engagement_id, status, public_token, amount_minor, currency")
        .eq("tenant_id", tenantId)
        .eq("engagement_id", engagementId);
      if (error) throw new Error(`payment requests: ${error.message}`);
      return (data ?? []) as NextStepRequest[];
    },
    mintSignPath: async (engagementId, email) =>
      (await mintJobContractSignLink(service, {
        tenantId,
        engagementId,
        email,
        ttlSeconds: JOB_CONTRACT_EMAIL_LINK_TTL_SECONDS,
      })).path,
  }, result);
}

async function sendBookingConfirmation(
  service: ReturnType<typeof createServiceClient>,
  payload: z.infer<typeof payloadSchema>,
  result: AcceptQuoteResult,
  t: AutomaticEmailTenant,
  nextSteps: QuoteNextSteps,
): Promise<void> {
  if (!result.quote_id) return;
  const { data: contact, error: contactError } = await service
    .rpc("quote_client_contact", { p_quote_id: result.quote_id })
    .maybeSingle();
  if (contactError) throw new Error(`contact lookup: ${contactError.message}`);

  const recipient = contact as { client_name: string | null; client_email: string | null } | null;
  if (!recipient?.client_email) return;

  const baseUrl = tenantBaseUrl(t);
  // Every booked client gets a login; the email signs them straight in (3 days).
  // Any failure: the email goes without the button.
  const signInUrl = await clientSignInUrlFor(service, {
    tenantId: t.id,
    email: recipient.client_email,
    engagementId: result.engagement_id ?? null,
    tenantBase: baseUrl,
  }).catch(() => null);
  // The client's email goes in the client's own language.
  const language = await resolveEmailLanguage(service, {
    tenantId: t.id,
    email: recipient.client_email,
    tenantDefault: t.language_default,
  });
  const outcome = await sendAutomaticEmail(service, {
    tenant: t,
    key: "booking_confirmed",
    quoteId: result.quote_id,
    to: recipient.client_email,
    language,
    variables: bookingConfirmedVariables(result, {
      recipientName: recipient.client_name,
      quoteUrl: `${baseUrl}/quote/${payload.token}`,
      signUrl: nextSteps.contractSignPath ? `${baseUrl}${nextSteps.contractSignPath}` : null,
      payUrl: nextSteps.depositPayPath ? `${baseUrl}${nextSteps.depositPayPath}` : null,
      signIn: signInUrl ? signInWording(language, signInUrl) : null,
      language,
    }),
  });
  console.log(`[accept-quote] booking_confirmed ${outcome} for quote ${result.quote_id}`);
}

/** The "Go to my page" button's wording; it goes above the email's closing line. */
function signInWording(language: Language, url: string) {
  const strings = getEmailStrings(language, EMAIL_TEMPLATE_NAMES.BOOKING_CONFIRMED);
  const text = (key: string) => (typeof strings[key] === "string" ? strings[key] as string : "");
  return { url, body: text("sign_in_body"), cta: text("sign_in_cta"), before: text("closing") };
}
