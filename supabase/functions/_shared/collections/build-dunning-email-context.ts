import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { formatCurrency, formatDate, localeFor } from "../email-dist/format.js";
import { resolveOfferingPrice } from "../email-dist/pricing.js";
import { loadEnrolmentFirstPayment } from "../payments/enrolment-first-payment.ts";
import { resolveDueMonthAmount } from "../payments/month-amount.ts";
import { resolveEnrolmentNotificationRecipient } from "../enrolment-recipient.ts";
import type { Language } from "../email-dist/i18n/languages.js";
import { copy, copyIn } from "../email-dist/i18n/copy.js";
import { currencyOf } from "../email-dist/currency.js";
import { MOST_PAID_LINE_KEY, mostHavePaid } from "../email-dist/automaticNudges.js";
import { ownWordsFor } from "../email-dist/emailTexts.js";
import { standardEmailWords } from "../email-dist/leadShare.js";
import { isReleaseIdFor } from "../email-dist/releases.js";
import { studioDate } from "../email-dist/studioTime.js";
import { isEarlyTenant } from "../ideas/flow.ts";
import type { PayWayLine } from "../email-dist/payText.js";

/** Places that count for "most have paid": holding a place, paid (active) or not yet. */
const HOLDING_PLACE = ["active", "pending_payment"];

/**
 * "Most families in this class have already paid." (owner, 23 Dec 2026, from the blog): only
 * when it is true for this class (mostHavePaid), the studio has it switched on and it has reached
 * the studio. The studio's own words when it saved some; else ours ("people" for an adult's place).
 * Any failed read: no line.
 */
export async function mostPaidLine(
  service: SupabaseClient,
  input: { tenantId: string; offeringId: string; language: Language; childPlace: boolean },
): Promise<string | null> {
  const [{ data: tenant }, { data: setting }, total, paid] = await Promise.all([
    service.from("tenants").select("name, subdomain, early_features, email_texts").eq("id", input.tenantId).maybeSingle(),
    service.from("tenant_automatic_emails").select("enabled")
      .eq("tenant_id", input.tenantId).eq("email_key", MOST_PAID_LINE_KEY).maybeSingle(),
    service.from("engagements").select("id", { count: "exact", head: true })
      .eq("tenant_id", input.tenantId).eq("offering_id", input.offeringId).in("status", HOLDING_PLACE),
    service.from("engagements").select("id", { count: "exact", head: true })
      .eq("tenant_id", input.tenantId).eq("offering_id", input.offeringId).eq("status", "active"),
  ]);
  if (!tenant || setting?.enabled === false) return null;
  if (total.error || paid.error || !mostHavePaid({ paid: paid.count ?? 0, total: total.count ?? 0 })) return null;
  if (!isReleaseIdFor(MOST_PAID_LINE_KEY, studioDate(), isEarlyTenant(tenant as { early_features?: boolean | null; subdomain?: string | null }))) {
    return null;
  }
  const own = ownWordsFor((tenant as { email_texts?: unknown }).email_texts, MOST_PAID_LINE_KEY, input.language).message;
  if (own) return own;
  return input.childPlace
    ? standardEmailWords(MOST_PAID_LINE_KEY, String(tenant.name ?? "")).message[input.language]
    : copy(input.language, "dunning.most_paid_group");
}

export type DunningKind = "renewal" | "enrolment_unpaid";

/** Pay-at-the-studio tenant: the reminder carries these instructions instead of a pay link. */
export interface OfflineDunningInput {
  instructions: string | null;
  /** The ways the studio takes, listed before its own words (studioPayText). */
  ways?: PayWayLine[];
  /** Day on which the unpaid place is released (ladder's last step). */
  cancelAfterDays: number;
}

export interface DunningEmailContext {
  recipientEmail: string;
  recipientName: string;
  recipientPersonId: string;
  variables: Record<string, unknown>;
  subject: string;
}

/**
 * The class as the reminder names it: "Noa's Kita 3-5" (dunning.class_for_child) when
 * it is a child's place (owner, 16 Dec 2026: every reminder names the child).
 */
export function classForChild(className: string, childName: string | null | undefined, language: Language): string {
  const child = (childName ?? "").trim().split(/\s+/)[0] ?? "";
  if (!child) return className;
  return copy(language, "dunning.class_for_child", { cls: className, child });
}

/**
 * The studio's own words for an automatic payment reminder (Notifications › Automatic emails),
 * with what OpalSwift must still say: the line about the place or the money (dunning.locked.*)
 * and "most families have already paid". Null when the studio kept our words.
 */
export function ownDunningWords(input: {
  emailTexts: unknown;
  key: "unpaid_reminder" | "card_renewal" | "monthly_reminder";
  language: Language;
  /** Locked line, already filled in (or null). */
  locked?: string | null;
  mostPaid?: string | null;
}): { ownMessage: string; ownSignoff: string } | null {
  const own = ownWordsFor(input.emailTexts, input.key, input.language);
  if (!own.message) return own.signoff ? { ownMessage: "", ownSignoff: own.signoff } : null;
  const extra = [input.locked, input.mostPaid].map((v) => v?.trim()).filter(Boolean).join(" ");
  return { ownMessage: extra ? `${own.message}\n\n${extra}` : own.message, ownSignoff: own.signoff };
}

/** The locked line for this step of a reminder: what happens to the place or the card. */
export function dunningLockedLine(
  language: Language,
  input:
    | { kind: "renewal"; attempt: number; date: string }
    | { kind: "enrolment_unpaid"; attempt: number; offlineDays?: number | null },
): string | null {
  if (input.kind === "renewal") {
    const attempt = Math.min(Math.max(input.attempt, 1), 3);
    return copy(language, `dunning.locked.renewal_${attempt}`, { date: input.date });
  }
  if (input.attempt < 2) return null;
  return input.offlineDays
    ? copy(language, "dunning.locked.unpaid_offline_2", { days: input.offlineDays })
    : copy(language, "dunning.locked.unpaid_link_2");
}

export function buildRenewalDunningEmailCopy(input: {
  language: Language;
  className: string;
  studentName: string;
  /** Set when the place is a child's (not the parent's own): named in the text. */
  childName?: string | null;
  attemptCount: number;
  nextActionAt: string | null;
}): Pick<DunningEmailContext, "variables" | "subject"> & {
  intro: string;
  ctaButton: string;
  dueDate: string;
  description: string;
} {
  const locale = localeFor(input.language);
  const description = `${input.studentName} — ${input.className}`;
  const cls = classForChild(input.className, input.childName, input.language);
  const dueDate = input.attemptCount >= 3 || !input.nextActionAt
    ? formatDate(new Date().toISOString(), locale)
    : formatDate(input.nextActionAt, locale);

  const t = copyIn(input.language);
  const attempt = Math.min(Math.max(input.attemptCount, 1), 3) as 1 | 2 | 3;
  const intro = t(`dunning.renewal_${attempt}`, { cls, date: dueDate });
  const ctaButton = t(attempt >= 3 ? "dunning.open_account" : "dunning.update_card");
  const subject = t("dunning.renewal_subject", { cls });

  return { intro, ctaButton, dueDate, description, subject, variables: {} };
}

export function buildEnrolmentUnpaidEmailCopy(input: {
  language: Language;
  className: string;
  studentName: string;
  /** Set when the place is a child's (not the parent's own): named in the text. */
  childName?: string | null;
  attemptCount: number;
  dueDate: string;
  /** Pay-at-the-studio tenant: no link, pay at the studio, place released on this day. */
  offline?: { cancelAfterDays: number };
  /** "Most families in this class have already paid." when it is true (mostPaidLine). */
  mostPaid?: string | null;
}): Pick<DunningEmailContext, "variables" | "subject"> & {
  intro: string;
  ctaButton: string;
  description: string;
} {
  const description = `${input.studentName} — ${input.className}`;
  const cls = classForChild(input.className, input.childName, input.language);
  const attempt = Math.min(Math.max(input.attemptCount, 1), 2) as 1 | 2;

  const t = copyIn(input.language);
  const standardIntro = input.offline
    ? t(`dunning.unpaid_offline_${attempt}`, { cls, days: input.offline.cancelAfterDays })
    : t(`dunning.unpaid_link_${attempt}`, { cls });
  const mostPaid = input.mostPaid?.trim();
  const intro = mostPaid ? `${standardIntro} ${mostPaid}` : standardIntro;
  const ctaButton = t("dunning.pay_now");
  const subject = t("dunning.unpaid_subject", { cls });

  return {
    intro,
    ctaButton,
    description,
    subject,
    variables: {},
  };
}

export async function buildDunningEmailContext(
  service: SupabaseClient,
  input: {
    kind: DunningKind;
    tenantId: string;
    engagementId: string;
    /** Renewal: the monthly schedule whose month is due. */
    billingScheduleId?: string;
    offeringId: string;
    personId: string;
    attemptCount: number;
    nextActionAt: string | null;
    paymentUrl: string;
    language: Language;
    linkExpiresAt?: Date;
    offline?: OfflineDunningInput;
  },
): Promise<DunningEmailContext | null> {
  const recipient = await resolveEnrolmentNotificationRecipient(
    service,
    input.tenantId,
    input.personId,
  );
  if (!recipient) return null;

  const { data: student } = await service
    .from("people")
    .select("name")
    .eq("id", input.personId)
    .eq("tenant_id", input.tenantId)
    .single();

  const studentName = (student?.name as string) ?? recipient.name;
  // A child's place: the parent gets the email, and it names the child.
  const childName = recipient.personId !== input.personId ? (student?.name as string | undefined) ?? null : null;

  const { data: offering } = await service
    .from("offerings")
    .select("name, price_minor, currency")
    .eq("id", input.offeringId)
    .eq("tenant_id", input.tenantId)
    .single();

  if (!offering) return null;

  const { data: tenant } = await service
    .from("tenants")
    .select("currency, email_texts")
    .eq("id", input.tenantId)
    .single();

  const classPriceMinor = offering.price_minor as number;
  const { amountMinor } = input.kind === "renewal" && input.billingScheduleId
    ? await resolveDueMonthAmount(service, { scheduleId: input.billingScheduleId, classPriceMinor })
    : await loadEnrolmentFirstPayment(service, input.engagementId, classPriceMinor);
  const pricing = resolveOfferingPrice({ price_minor: amountMinor });
  const currency = currencyOf(offering.currency, tenant?.currency);
  const locale = localeFor(input.language);
  const className = (offering.name as string) ?? "Class";
  const amountOutstandingFormatted = formatCurrency(pricing.totalMinor, currency, locale);

  if (input.kind === "renewal") {
    const copy = buildRenewalDunningEmailCopy({
      language: input.language,
      className,
      studentName,
      childName,
      attemptCount: input.attemptCount,
      nextActionAt: input.nextActionAt,
    });

    return {
      recipientEmail: recipient.email,
      recipientName: recipient.name,
      recipientPersonId: recipient.personId,
      subject: copy.subject,
      variables: {
        subject: copy.subject,
        recipientName: recipient.name,
        enrolledClassName: className,
        className,
        amountOutstandingFormatted,
        amountFormatted: amountOutstandingFormatted,
        dueDate: copy.dueDate,
        paymentUrl: input.paymentUrl,
        description: copy.description,
        intro: copy.intro,
        ctaButton: copy.ctaButton,
        ...(ownDunningWords({
          emailTexts: tenant?.email_texts,
          key: "card_renewal",
          language: input.language,
          locked: dunningLockedLine(input.language, { kind: "renewal", attempt: input.attemptCount, date: copy.dueDate }),
        }) ?? {}),
      },
    };
  }

  const linkExpiresAt = input.linkExpiresAt ?? new Date(Date.now() + 7 * 24 * 3600 * 1000);
  const dueDate = formatDate(linkExpiresAt.toISOString(), locale);
  const mostPaid = await mostPaidLine(service, {
    tenantId: input.tenantId,
    offeringId: input.offeringId,
    language: input.language,
    childPlace: childName !== null,
  }).catch(() => null);
  const copy = buildEnrolmentUnpaidEmailCopy({
    language: input.language,
    className,
    studentName,
    childName,
    attemptCount: input.attemptCount,
    dueDate,
    offline: input.offline ? { cancelAfterDays: input.offline.cancelAfterDays } : undefined,
    mostPaid,
  });
  const own = ownDunningWords({
    emailTexts: tenant?.email_texts,
    key: "unpaid_reminder",
    language: input.language,
    locked: dunningLockedLine(input.language, {
      kind: "enrolment_unpaid",
      attempt: input.attemptCount,
      offlineDays: input.offline ? input.offline.cancelAfterDays : null,
    }),
    mostPaid,
  });

  return {
    recipientEmail: recipient.email,
    recipientName: recipient.name,
    recipientPersonId: recipient.personId,
    subject: copy.subject,
    variables: {
      subject: copy.subject,
      recipientName: recipient.name,
      enrolledClassName: className,
      className,
      amountOutstandingFormatted,
      amountFormatted: amountOutstandingFormatted,
      dueDate,
      paymentUrl: input.paymentUrl,
      description: copy.description,
      intro: copy.intro,
      ctaButton: copy.ctaButton,
      ...(input.offline
        ? { offlinePayment: true, offlineInstructions: input.offline.instructions ?? "", offlineWays: input.offline.ways ?? [] }
        : {}),
      ...(own ?? {}),
    },
  };
}
