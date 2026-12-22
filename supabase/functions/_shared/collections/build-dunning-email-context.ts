import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { formatCurrency, formatDate, localeFor } from "../email-dist/format.js";
import { resolveOfferingPrice } from "../email-dist/pricing.js";
import { loadEnrolmentFirstPayment } from "../payments/enrolment-first-payment.ts";
import { resolveDueMonthAmount } from "../payments/month-amount.ts";
import { resolveEnrolmentNotificationRecipient } from "../enrolment-recipient.ts";
import type { Language } from "../email-dist/i18n/languages.js";
import { currencyOf } from "../email-dist/currency.js";

export type DunningKind = "renewal" | "enrolment_unpaid";

/** Pay-at-the-studio tenant: the reminder carries these instructions instead of a pay link. */
export interface OfflineDunningInput {
  instructions: string | null;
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
 * The class as the reminder names it: "Noa's Kita 3-5" / "Kita 3-5 של נועה" when
 * it is a child's place (owner, 16 Dec 2026: every reminder names the child).
 */
export function classForChild(className: string, childName: string | null | undefined, language: Language): string {
  const child = (childName ?? "").trim().split(/\s+/)[0] ?? "";
  if (!child) return className;
  return language === "he" ? `${className} של ${child}` : `${child}'s ${className}`;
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

  const intros: Record<Language, Record<1 | 2 | 3, string>> = {
    en: {
      1: `This month's payment for ${cls} didn't go through. This often happens when a card is renewed. We'll try again on ${dueDate}, or you can update your card with the button below.`,
      2: `We tried again but this month's payment for ${cls} still didn't go through. We'll try once more on ${dueDate}.`,
      3: `We weren't able to take this month's payment for ${cls}, so we've paused the monthly charge for now. Could you check your card details in your account? Nothing else changes.`,
    },
    he: {
      1: `התשלום החודשי על ${cls} לא עבר הפעם. זה קורה לא פעם כשכרטיס מתחדש. ננסה שוב ב-${dueDate}, ואפשר גם לעדכן את הכרטיס בכפתור למטה.`,
      2: `ניסינו שוב, אבל התשלום החודשי על ${cls} עדיין לא עבר. ננסה פעם נוספת ב-${dueDate}.`,
      3: `לא הצלחנו לגבות את התשלום החודשי על ${cls}, ולכן עצרנו את החיוב החודשי בינתיים. נשמח אם תבדקו את פרטי הכרטיס בחשבון שלכם. שום דבר אחר לא משתנה.`,
    },
  };

  const ctaButtons: Record<Language, Record<"retry" | "portal", string>> = {
    en: { retry: "Update my card", portal: "Open my account" },
    he: { retry: "לעדכון הכרטיס", portal: "לחשבון שלי" },
  };

  const attempt = Math.min(Math.max(input.attemptCount, 1), 3) as 1 | 2 | 3;
  const intro = intros[input.language][attempt];
  const ctaButton = attempt >= 3
    ? ctaButtons[input.language].portal
    : ctaButtons[input.language].retry;

  const subject = input.language === "he"
    ? `לגבי התשלום החודשי על ${cls}`
    : `About this month's payment for ${cls}`;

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
}): Pick<DunningEmailContext, "variables" | "subject"> & {
  intro: string;
  ctaButton: string;
  description: string;
} {
  const description = `${input.studentName} — ${input.className}`;
  const cls = classForChild(input.className, input.childName, input.language);
  const attempt = Math.min(Math.max(input.attemptCount, 1), 2) as 1 | 2;

  const intros: Record<Language, Record<1 | 2, string>> = input.offline
    ? {
      en: {
        1: `Thank you for choosing ${cls}. Just a friendly reminder that the payment hasn't reached us yet. You can pay the studio in cash or by bank transfer; the details are below.`,
        2: `Another quick reminder about the payment for ${cls}. We keep the place for ${input.offline.cancelAfterDays} days from enrolling, so please pay the studio when you can. The details are below.`,
      },
      he: {
        1: `תודה שבחרתם ב${cls}. רק תזכורת קטנה: התשלום עדיין לא הגיע אלינו. אפשר לשלם לסטודיו במזומן או בהעברה בנקאית, והפרטים למטה.`,
        2: `עוד תזכורת קטנה לגבי התשלום על ${cls}. אנחנו שומרים את המקום ${input.offline.cancelAfterDays} ימים מההרשמה, אז נשמח אם תשלמו לסטודיו כשיתאפשר. הפרטים למטה.`,
      },
    }
    : {
      en: {
        1: `Thank you for choosing ${cls}. Just a friendly reminder that the payment hasn't come through yet. You can pay with the link below whenever suits you.`,
        2: `Another quick reminder about the payment for ${cls}. Paying with the link below keeps the place yours.`,
      },
      he: {
        1: `תודה שבחרתם ב${cls}. רק תזכורת קטנה: התשלום עדיין לא הגיע אלינו. אפשר לשלם בקישור למטה, מתי שנוח לכם.`,
        2: `עוד תזכורת קטנה לגבי התשלום על ${cls}. תשלום בקישור למטה שומר לכם את המקום.`,
      },
    };

  const ctaButton = input.language === "he" ? "לתשלום" : "Pay now";

  const subject = input.language === "he"
    ? `המקום שלכם ב${cls}`
    : `Your place in ${cls}`;

  return {
    intro: intros[input.language][attempt],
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
    .select("currency")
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
      },
    };
  }

  const linkExpiresAt = input.linkExpiresAt ?? new Date(Date.now() + 7 * 24 * 3600 * 1000);
  const dueDate = formatDate(linkExpiresAt.toISOString(), locale);
  const copy = buildEnrolmentUnpaidEmailCopy({
    language: input.language,
    className,
    studentName,
    childName,
    attemptCount: input.attemptCount,
    dueDate,
    offline: input.offline ? { cancelAfterDays: input.offline.cancelAfterDays } : undefined,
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
        ? { offlinePayment: true, offlineInstructions: input.offline.instructions ?? "" }
        : {}),
    },
  };
}
