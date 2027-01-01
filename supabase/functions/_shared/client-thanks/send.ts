/**
 * Sends the client thank-you emails (copy.ts). Each is sent once (notification_log
 * dunning_key) and never fails the request that triggered it: errors are logged only.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { formatCurrency } from "../email-dist/format.js";
import { announcementAlreadySent, sendLoggedAnnouncementOnce } from "../logged-announcement.ts";
import { TENANT_SENDER_COLUMNS } from "../notification-from.ts";
import { resolveEnrolmentNotificationRecipient } from "../enrolment-recipient.ts";
import { resolveEmailLanguage } from "../resolve-email-language.ts";
import { tenantBaseUrl } from "../tenant-url.ts";
import { buildEnrolmentPayUrl } from "../enrolment-pay-url.ts";
import { buildClassDetailsForEmail } from "../build-enrolment-confirmation-payload.ts";
import { payDirectHow, studioPayDirect } from "../photo-shop/pay-direct.ts";
import { isOwnWayMethod, methodAsksForProof, type PayDirectMethod } from "../email-dist/paymentMethods.js";
import { seedScope, type SeedTenant } from "../signed-template-seed.ts";
import { buildClientEnrolThanksEmail, buildClientFormSignedEmail, buildClientProofThanksEmail, type EnrolPayStage } from "./copy.ts";
import type { Language } from "../email-dist/i18n/languages.js";

export const PROOF_THANKS_TEMPLATE = "payment_proof_thanks";
export const ENROL_THANKS_TEMPLATE = "enrol_thanks";
export const FORM_SIGNED_TEMPLATE = "form_signed_thanks";

/** The dunning_key of the one "how to complete the enrolment" email per enrolment. */
export const enrolThanksKey = (engagementId: string) => `enrol_thanks:${engagementId}`;

async function loadTenant(service: SupabaseClient, tenantId: string): Promise<Record<string, unknown> | null> {
  const { data } = await service
    .from("tenants")
    .select(`id, name, language_default, primary_color, accent_color, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", tenantId)
    .maybeSingle();
  return (data as Record<string, unknown> | null) ?? null;
}

const money = (minor: number | null, currency: string | null, language: Language) =>
  minor && currency ? formatCurrency(minor, currency, language) : "";

/** Whose name goes in the email: the child's when the recipient is a parent, else none. */
async function studentNameFor(
  service: SupabaseClient,
  personId: string,
  recipientPersonId: string,
): Promise<string | null> {
  if (personId === recipientPersonId) return null;
  const { data } = await service.from("people").select("name").eq("id", personId).maybeSingle();
  const name = String(data?.name ?? "").trim();
  return name || null;
}

/**
 * "Thank you, we've got your payment screenshot". `key` is unique per screenshot.
 * `what` is per language because a photo order says "3 photos".
 */
export async function thankClientForProof(service: SupabaseClient, p: {
  tenantId: string;
  personId: string;
  key: string;
  what: (language: Language) => string;
  amountMinor: number | null;
  currency: string | null;
  variables?: Record<string, unknown>;
}): Promise<boolean> {
  try {
    if (await announcementAlreadySent(service, p.tenantId, p.key)) return false;
    const tenant = await loadTenant(service, p.tenantId);
    if (!tenant) return false;
    const recipient = await resolveEnrolmentNotificationRecipient(service, p.tenantId, p.personId);
    if (!recipient) return false;
    const language = await resolveEmailLanguage(service, {
      tenantId: p.tenantId,
      personId: recipient.personId,
      tenantDefault: tenant.language_default as string | null,
    });
    const email = buildClientProofThanksEmail({
      language,
      studioName: String(tenant.name ?? ""),
      recipientName: recipient.name,
      what: p.what(language),
      totalFormatted: money(p.amountMinor, p.currency, language),
    });
    return (await sendLoggedAnnouncementOnce(service, {
      tenant,
      tenantId: p.tenantId,
      to: recipient.email,
      personId: recipient.personId,
      language,
      key: p.key,
      templateName: PROOF_THANKS_TEMPLATE,
      ...email,
      variables: p.variables,
    })) === "sent";
  } catch (e) {
    console.error("[client-thanks] screenshot thank-you failed", String(e));
    return false;
  }
}

/** True when this enrolment already had its "how to complete the enrolment" email. */
export function enrolThanksSent(service: SupabaseClient, tenantId: string, engagementId: string): Promise<boolean> {
  return announcementAlreadySent(service, tenantId, enrolThanksKey(engagementId));
}

/**
 * "Thank you, how to complete the enrolment" when the family pays the studio directly: once per enrolment.
 * method: the way they picked (null: not known, e.g. a screenshot sent without picking).
 */
export async function thankClientForEnrolment(service: SupabaseClient, p: {
  tenantId: string;
  engagementId: string;
  method: PayDirectMethod | null;
  proofSent: boolean;
  amountMinor: number | null;
  currency: string | null;
}): Promise<boolean> {
  try {
    const key = enrolThanksKey(p.engagementId);
    if (await announcementAlreadySent(service, p.tenantId, key)) return false;
    const { data: eng } = await service
      .from("engagements")
      .select("id, person_id, offering_id, status")
      .eq("id", p.engagementId)
      .eq("tenant_id", p.tenantId)
      .maybeSingle();
    if (!eng?.person_id || eng.status !== "pending_payment") return false;
    const [tenant, { data: offering }] = await Promise.all([
      loadTenant(service, p.tenantId),
      service
        .from("offerings")
        .select("name, day_of_week, start_time, end_time, season_id")
        .eq("id", eng.offering_id as string)
        .maybeSingle(),
    ]);
    if (!tenant || !offering) return false;
    const recipient = await resolveEnrolmentNotificationRecipient(service, p.tenantId, eng.person_id as string);
    if (!recipient) return false;
    const language = await resolveEmailLanguage(service, {
      tenantId: p.tenantId,
      personId: recipient.personId,
      tenantDefault: tenant.language_default as string | null,
    });
    // A studio's own way: its name and its screenshot tick come from the studio's ways.
    const ways = isOwnWayMethod(p.method) ? (await studioPayDirect(service, p.tenantId))?.ways ?? null : null;
    const stage: EnrolPayStage = p.proofSent
      ? "proof_sent"
      : p.method && !methodAsksForProof(p.method, ways)
      ? "pay_studio"
      : "send_proof";
    const [details, studentName, pay] = await Promise.all([
      buildClassDetailsForEmail(service, offering, language),
      studentNameFor(service, eng.person_id as string, recipient.personId),
      stage === "send_proof"
        ? buildEnrolmentPayUrl(service, {
          appBaseUrl: tenantBaseUrl(tenant as unknown as { subdomain: string; custom_domain?: string | null }),
          engagementId: p.engagementId,
          tenantId: p.tenantId,
          recipientEmail: recipient.email,
        })
        : Promise.resolve({ paymentUrl: "" }),
    ]);
    const email = buildClientEnrolThanksEmail({
      language,
      studioName: String(tenant.name ?? ""),
      recipientName: recipient.name,
      studentName,
      className: String(offering.name ?? ""),
      totalFormatted: money(p.amountMinor, p.currency, language),
      payHow: p.method ? payDirectHow(language, [p.method], ways) : "",
      stage,
      classDetails: { day: details.day, time: details.time, startDate: details.startDate },
      payUrl: pay.paymentUrl,
    });
    return (await sendLoggedAnnouncementOnce(service, {
      tenant,
      tenantId: p.tenantId,
      to: recipient.email,
      personId: recipient.personId,
      language,
      key,
      templateName: ENROL_THANKS_TEMPLATE,
      ...email,
      variables: { engagement_id: p.engagementId },
      // Still to pay: a reply with a payment screenshot is saved on the place (owner, 24 Dec 2026).
      ...(stage === "proof_sent" ? {} : { replyFor: { engagement_id: p.engagementId } }),
    })) === "sent";
  } catch (e) {
    console.error("[client-thanks] enrolment thank-you failed", String(e));
    return false;
  }
}

/**
 * "Thank you, we've got the health declaration" (or the studio's other signed form), to the
 * person who signed it. Once per signed record. Never includes the answers.
 */
export async function thankClientForSignedForm(service: SupabaseClient, p: {
  tenantId: string;
  evidenceId: string;
  personId: string;
  signerEmail: string | null;
  signerName: string;
}): Promise<boolean> {
  try {
    const to = String(p.signerEmail ?? "").trim();
    if (!to) return false;
    const key = `form_signed:${p.evidenceId}`;
    if (await announcementAlreadySent(service, p.tenantId, key)) return false;
    const [tenant, { data: scopeRow }, { data: person }] = await Promise.all([
      loadTenant(service, p.tenantId),
      service
        .from("tenants")
        .select("id, name, skin, language_default, contact_email, health_declaration, verticals(name_en, name_he, default_switches, legal_addon)")
        .eq("id", p.tenantId)
        .maybeSingle(),
      service.from("people").select("name, email").eq("id", p.personId).eq("tenant_id", p.tenantId).maybeSingle(),
    ]);
    if (!tenant) return false;
    const healthDeclaration = scopeRow ? seedScope(scopeRow as unknown as SeedTenant).healthDeclarations : false;
    // Signed for themselves (same email as the person): no child's name.
    const personEmail = String(person?.email ?? "").trim().toLowerCase();
    const studentName = personEmail && personEmail === to.toLowerCase()
      ? null
      : (String(person?.name ?? "").trim() || null);
    const language = await resolveEmailLanguage(service, {
      tenantId: p.tenantId,
      personId: p.personId,
      tenantDefault: tenant.language_default as string | null,
    });
    const email = buildClientFormSignedEmail({
      language,
      studioName: String(tenant.name ?? ""),
      recipientName: p.signerName,
      studentName,
      healthDeclaration,
    });
    return (await sendLoggedAnnouncementOnce(service, {
      tenant,
      tenantId: p.tenantId,
      to,
      personId: p.personId,
      language,
      key,
      templateName: FORM_SIGNED_TEMPLATE,
      ...email,
      variables: { waiver_evidence_id: p.evidenceId },
    })) === "sent";
  } catch (e) {
    console.error("[client-thanks] signed form thank-you failed", String(e));
    return false;
  }
}
