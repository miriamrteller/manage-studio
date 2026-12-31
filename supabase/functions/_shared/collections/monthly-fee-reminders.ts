/**
 * The monthly payment reminders (owner yes, 31 Dec 2026, on the drawing), sent by run-auto-emails
 * every morning. Rules and days: packages/shared/src/monthlyFees.ts.
 *
 *   the studio   one email each month, 2 days before the first reminder: who will be reminded, so a
 *                month paid in cash or by transfer can be recorded in time;
 *   the family   a polite reminder on the first day, and a second and last one on the second day,
 *                while the month is still open. Never the day the studio heard, never on Shabbat or
 *                a holiday. Recording the payment stops them. Nobody loses a place by this.
 *
 * Not reminded: a family whose card is charged each month (a failed charge has its own emails), a
 * pupil who isn't active, a family with no email or that turned email off. Each email is claimed
 * first in notification_log (unique dunning_key), so it goes once. One that fails is reported,
 * tried again by the next run where that is right (retryable) and never stops the rest. A run that takes
 * long stops between two families; the second run of the morning, or the next day's, goes on.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { reportEdgeError } from "../monitoring.ts";
import { mustRead } from "../edge-runtime/must-read.ts";
import { readAll } from "../read-all.ts";
import { EmailBouncedError, EmailResultUnknownError, sendHtmlEmail } from "../email-client.ts";
import { EMAIL_TEMPLATE_NAMES, sendRenderedEmail } from "../email-send.ts";
import { resolveTenantSender, TENANT_SENDER_COLUMNS, type TenantSender, type TenantSenderInput } from "../notification-from.ts";
import { tenantBaseUrl, TENANT_URL_COLUMNS } from "../tenant-url.ts";
import { resolveEmailLanguage } from "../resolve-email-language.ts";
import { studioPayTextFor } from "../payments/pay-text.ts";
import { createCardLinkCharge } from "../payments/card-link.ts";
import { getPaymentProviderForTenant } from "../payments/index.ts";
import { STUDIO_CARD_COLUMNS, studioCardFacts } from "../payments/card-offered.ts";
import { isEarlyTenant } from "../ideas/flow.ts";
import { classForChild, ownDunningWords } from "./build-dunning-email-context.ts";
import { loadOpenMonthlyFees, monthlyFeeRecipients, monthlyFeesSent, monthlyReminderSetting, type OpenMonthlyFee, type Recipient } from "./monthly-fees.ts";
import { cardLinkShown, cardPaymentOffered } from "../email-dist/providerPairing.js";
import { currencyOf } from "../email-dist/currency.js";
import { formatCalendarDay, formatCurrency } from "../email-dist/format.js";
import { copyIn } from "../email-dist/i18n/copy.js";
import { type Language, languageOf } from "../email-dist/i18n/languages.js";
import { emailButtonHtml, emailColour, emailPageShell, escapeHtml, standardEmailWords } from "../email-dist/leadShare.js";

import {
  MONTHLY_NOTICE_TEMPLATE,
  MONTHLY_REMINDER_KEY,
  monthlyFeeKey,
  monthlyNoticeDue,
  type MonthlyReminderStep,
  monthNames,
  nextMonthlyReminder,
} from "../email-dist/monthlyFees.js";
import { personGetsReminders } from "../email-dist/personStatus.js";
import { resolveOfferingPrice } from "../email-dist/pricing.js";
import { isReleaseIdFor } from "../email-dist/releases.js";
import { studioDate } from "../email-dist/studioTime.js";

type Service = SupabaseClient;

export interface MonthlyFeeCounts {
  studios: number;
  notices: number;
  reminders: number;
  skipped: number;
  failed: number;
  /** Left for the next run: this one was taking long. */
  later: number;
}

export interface MonthlyFeeTenant {
  id: string;
  name: string;
  currency: string | null;
  language_default: string | null;
  primary_color: string | null;
  accent_color: string | null;
  email_texts: unknown;
  early_features: boolean | null;
  subdomain: string | null;
  payment_provider: string | null;
  takes_cards: boolean | null;
}

const TENANT_COLUMNS = [...new Set(
  `id, name, currency, language_default, primary_color, accent_color, email_texts, early_features, ${STUDIO_CARD_COLUMNS}, ${TENANT_URL_COLUMNS}, ${TENANT_SENDER_COLUMNS}`
    .split(",").map((c) => c.trim()),
)].join(", ");

interface Due {
  fee: OpenMonthlyFee;
  to: Recipient;
}

/** What is still open for one enrolment, in one amount. */
export const openTotal = (fee: OpenMonthlyFee): number => fee.amounts.reduce((sum, a) => sum + a, 0);

/** Pure: what the family's reminder says. */
export function monthlyReminderWords(input: {
  language: Language;
  className: string;
  /** Set when the place is a child's: the email goes to the parent and names the child. */
  childName: string | null;
  months: string[];
  amount: string;
  partPaid: boolean;
  savesCard: boolean;
  today: string;
}): { subject: string; fact: string } {
  const t = copyIn(input.language);
  const vars = {
    cls: classForChild(input.className, input.childName, input.language),
    month: monthNames(input.months, input.language, input.today),
    amount: input.amount,
  };
  const several = input.months.length > 1;
  const fact = t(several ? "monthly_fee.fact_many" : input.partPaid ? "monthly_fee.fact_rest" : "monthly_fee.fact_one", vars);
  return {
    subject: t(several ? "monthly_fee.subject_many" : "monthly_fee.subject_one", vars),
    fact: input.savesCard ? `${fact} ${t("monthly_fee.saves_card")}` : fact,
  };
}

/** Pure: the studio's email. */
export function monthlyNoticeEmail(input: {
  language: Language;
  studio: string;
  colour: string | null;
  families: Array<{ name: string; className: string; months: string[]; amount: string }>;
  month: string;
  remindOn: string;
  today: string;
  owedUrl: string;
}): { subject: string; html: string; text: string } {
  const { language, today } = input;
  const t = copyIn(language);
  const vars = {
    count: input.families.length,
    month: monthNames([input.month], language, today),
    date: formatCalendarDay(input.remindOn, language, { day: "numeric", month: "long", year: undefined }),
  };
  const line = (f: (typeof input.families)[number]) =>
    [f.name, `${f.className}, ${monthNames(f.months, language, today)}`, f.amount].join(" · ");
  const subject = t(input.families.length === 1 ? "monthly_fee.notice_subject_one" : "monthly_fee.notice_subject_many", vars);
  const intro = t("monthly_fee.notice_intro", vars);
  const record = t("monthly_fee.notice_record", vars);
  const change = t("monthly_fee.notice_change");
  const button = t("monthly_fee.notice_button");
  const html = emailPageShell(
    language,
    `<p>${escapeHtml(intro)}</p><ul>${input.families.map((f) => `<li>${escapeHtml(line(f))}</li>`).join("")}</ul>` +
      `<p>${escapeHtml(record)}</p>${emailButtonHtml(input.owedUrl, button, emailColour(input.colour))}` +
      `<p style="font-size:13px;color:#4B5563">${escapeHtml(change)}</p>`,
  );
  const text = [intro, input.families.map((f) => `- ${line(f)}`).join("\n"), record, `${button}: ${input.owedUrl}`, change].join("\n\n") + "\n";
  return { subject, html, text };
}

export interface MonthlyFeeDeps {
  sendHtml: typeof sendHtmlEmail;
  sendRendered: typeof sendRenderedEmail;
  payPage: typeof payPageFor;
  report: typeof reportEdgeError;
}

/** The card page for the one month that is open, when this studio can take it; else null (its ways to pay). */
async function payPageFor(service: Service, tenant: MonthlyFeeTenant, fee: OpenMonthlyFee): Promise<string | null> {
  const studio = studioCardFacts(tenant);
  // (An older plan can stand on an earlier month than the one that is open.)
  if (fee.months.length !== 1 || fee.firstPartPaid || fee.planMonth !== fee.months[0]) return null;
  if (!cardLinkShown(studio.paymentProvider, false) || !cardPaymentOffered(studio, { kind: "checkout" })) return null;
  const result = await createCardLinkCharge(service, { tenantId: tenant.id, engagementId: fee.engagementId }, {
    createCharge: async (params) => (await getPaymentProviderForTenant(service, tenant.id)).createCharge(params),
    priceMinor: (price) => resolveOfferingPrice({ price_minor: price }).totalMinor,
  });
  return result.ok && result.period === fee.months[0] && result.amountMinor === fee.amounts[0] ? result.pageUrl : null;
}

const DEPS: MonthlyFeeDeps = { sendHtml: sendHtmlEmail, sendRendered: sendRenderedEmail, payPage: payPageFor, report: reportEdgeError };

/** The start of failure_reason when sending again would be wrong (retryable, below). */
const NOT_AGAIN = "Not tried again: ";

/**
 * False when the address takes no email, or when a family's email may have gone already (the mail
 * service gave no answer). The studio's own email is tried again then: hearing twice does no harm,
 * and its families wait until it has heard.
 */
function retryable(err: unknown, toStudio: boolean): boolean {
  if (err instanceof EmailBouncedError) return false;
  return toStudio || !(err instanceof EmailResultUnknownError);
}

/**
 * Takes an email's place in the log, once ever; null when it has gone (or is going) already. One the
 * mail service clearly refused is tried again by the next run.
 */
async function claim(service: Service, row: {
  tenantId: string;
  personId: string | null;
  email: string;
  template: string;
  subject: string;
  key: string;
  month: string;
  /** Kept in the log for the studio's History. */
  variables: Record<string, unknown>;
}): Promise<string | null> {
  const { data, error } = await service
    .from("notification_log")
    .insert({
      tenant_id: row.tenantId,
      recipient_person_id: row.personId,
      recipient_email: row.email,
      channel: "email",
      template_name: row.template,
      subject: row.subject,
      status: "pending",
      variables: { ...row.variables, dunning_key: row.key, monthly_fee_month: row.month },
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    const { data: again, error: againError } = await service
      .from("notification_log")
      .update({ status: "pending", failure_reason: null })
      .eq("tenant_id", row.tenantId)
      .eq("template_name", row.template)
      .eq("status", "failed")
      .contains("variables", { dunning_key: row.key })
      .not("failure_reason", "like", `${NOT_AGAIN}%`)
      .select("id");
    if (againError) throw new Error(`could not try the email again: ${againError.message}`);
    return (again?.[0] as { id: string } | undefined)?.id ?? null;
  }
  if (error || !data) throw new Error(`could not log the email: ${error?.message ?? "no answer"}`);
  return (data as { id: string }).id;
}

/** Sends a claimed email and writes down how it went. False when it failed. */
async function sendClaimed(
  service: Service,
  id: string,
  toStudio: boolean,
  send: () => Promise<{ id: string | null }>,
  deps: MonthlyFeeDeps,
): Promise<boolean> {
  try {
    const sent = await send();
    const { error } = await service.from("notification_log")
      .update({ status: "sent", sent_at: new Date().toISOString(), external_msg_id: sent.id })
      .eq("id", id);
    if (error) console.error("[monthly-fees] sent, but not marked:", id, error.message);
    return true;
  } catch (err) {
    console.error("[monthly-fees] not sent:", id, err instanceof Error ? err.message : err);
    await deps.report(err, "monthly-fee-reminders", { notification_id: id });
    const { error } = await service.from("notification_log")
      .update({ status: "failed", failure_reason: `${retryable(err, toStudio) ? "" : NOT_AGAIN}${err instanceof Error ? err.message : "Email delivery failed"}`.slice(0, 500) })
      .eq("id", id);
    if (error) console.error("[monthly-fees] failure not marked:", id, error.message);
    return false;
  }
}

async function tellStudio(
  service: Service,
  tenant: MonthlyFeeTenant,
  sender: TenantSender,
  due: Due[],
  when: { today: string; month: string; remindOn: string },
  counts: MonthlyFeeCounts,
  deps: MonthlyFeeDeps,
): Promise<void> {
  const admins = mustRead(
    await service
      .from("user_profiles")
      .select("id, email, language")
      .eq("tenant_id", tenant.id)
      .contains("role", ["tenant_admin"])
      .eq("is_platform_support", false)
      .limit(100),
    "the studio's admins",
  ) ?? [];
  for (const admin of admins as Array<{ id: string; email: string | null; language: string | null }>) {
    const email = admin.email?.trim().toLowerCase();
    if (!email) continue;
    const language = languageOf(admin.language ?? tenant.language_default);
    const built = monthlyNoticeEmail({
      language,
      studio: tenant.name,
      colour: tenant.primary_color,
      families: due.map(({ fee }) => ({
        name: fee.personName,
        className: fee.className,
        months: fee.months,
        amount: formatCurrency(openTotal(fee), currencyOf(fee.currency, tenant.currency), language),
      })),
      month: when.month,
      remindOn: when.remindOn,
      today: when.today,
      owedUrl: `${tenantBaseUrl(tenant as unknown as Parameters<typeof tenantBaseUrl>[0])}/admin/finance/owed`,
    });
    const id = await claim(service, {
      tenantId: tenant.id,
      personId: null,
      email,
      template: MONTHLY_NOTICE_TEMPLATE,
      subject: built.subject,
      key: `${monthlyFeeKey("studio", when.month, "notice")}:${admin.id}`,
      month: when.month,
      variables: { reminders: due.length },
    });
    if (!id) {
      counts.skipped += 1;
      continue;
    }
    const ok = await sendClaimed(service, id, true, () => deps.sendHtml({ to: email, from: sender.from, replyTo: sender.replyTo, ...built }), deps);
    counts[ok ? "notices" : "failed"] += 1;
  }
}

async function remindFamily(
  service: Service,
  tenant: MonthlyFeeTenant,
  sender: TenantSender,
  { fee, to }: Due,
  when: { today: string; month: string; step: MonthlyReminderStep },
  counts: MonthlyFeeCounts,
  deps: MonthlyFeeDeps,
): Promise<void> {
  const language = await resolveEmailLanguage(service, {
    tenantId: tenant.id,
    personId: to.personId,
    tenantDefault: tenant.language_default,
  });
  const t = copyIn(language);
  const amount = formatCurrency(openTotal(fee), currencyOf(fee.currency, tenant.currency), language);
  // No card page (or the provider didn't answer): the studio's own ways to pay, never no email.
  const [payUrl, payText] = await Promise.all([
    deps.payPage(service, tenant, fee).catch(async (err) => {
      await deps.report(err, "monthly-fee-reminders", { step: "pay_page" });
      return null;
    }),
    studioPayTextFor(service, tenant.id),
  ]);
  const { subject, fact } = monthlyReminderWords({
    language,
    className: fee.className,
    childName: to.personId !== fee.personId ? fee.personName : null,
    months: fee.months,
    amount,
    partPaid: fee.firstPartPaid,
    savesCard: !!payUrl,
    today: when.today,
  });
  const own = ownDunningWords({ emailTexts: tenant.email_texts, key: MONTHLY_REMINDER_KEY, language, locked: fact });
  const variables = {
    subject,
    recipientName: to.name,
    enrolledClassName: fee.className,
    amountOutstandingFormatted: amount,
    amountFormatted: amount,
    dueDate: formatCalendarDay(`${fee.months[0]}-01`, language, { day: "numeric", month: "long", year: "numeric" }),
    description: `${fee.personName}, ${fee.className}`,
    intro: escapeHtml(`${standardEmailWords(MONTHLY_REMINDER_KEY, tenant.name).message[language]} ${fact}`),
    afterText: t("monthly_fee.already_paid"),
    paymentUrl: payUrl ?? "",
    ctaButton: t("monthly_fee.pay", { amount }),
    ...(payUrl ? {} : { offlinePayment: true, offlineInstructions: payText.ownWords ?? "", offlineWays: payText.ways }),
    ...(own ?? {}),
  };
  const id = await claim(service, {
    tenantId: tenant.id,
    personId: to.personId,
    email: to.email,
    template: "payment_reminder",
    subject,
    key: monthlyFeeKey(fee.engagementId, when.month, when.step),
    month: when.month,
    variables: { ...variables, engagement_id: fee.engagementId },
  });
  if (!id) {
    counts.skipped += 1;
    return;
  }
  const ok = await sendClaimed(service, id, false, () =>
    deps.sendRendered({
      to: to.email,
      from: sender.from,
      replyTo: sender.replyTo,
      subject,
      renderInput: {
        templateName: EMAIL_TEMPLATE_NAMES.PAYMENT_REMINDER,
        language,
        schoolName: tenant.name,
        tenantColors: { primary_color: tenant.primary_color, accent_color: tenant.accent_color },
        variables,
      },
    }), deps);
  counts[ok ? "reminders" : "failed"] += 1;
}

/** A run stops starting new emails after this long, well inside an Edge Function's limit. */
const RUN_FOR_MS = 60_000;

/** One studio's turn. Exported for tests. */
export async function runStudioMonthlyFees(
  service: Service,
  tenant: MonthlyFeeTenant,
  today: string,
  counts: MonthlyFeeCounts,
  deps: MonthlyFeeDeps = DEPS,
  stopAt = Number.POSITIVE_INFINITY,
): Promise<void> {
  if (!isReleaseIdFor(MONTHLY_REMINDER_KEY, today, isEarlyTenant(tenant))) return;
  const setting = await monthlyReminderSetting(service, tenant.id);
  if (!setting.on) return;
  const month = today.slice(0, 7);
  const sentOn = await monthlyFeesSent(service, tenant.id, month);
  const notice = sentOn("studio", "notice");
  const noticeDue = !notice && monthlyNoticeDue(today, setting.days);
  // The day the first families hear, when the studio hears today.
  const first = noticeDue ? nextMonthlyReminder(today, setting.days, { notice: today, first: null, second: null }) : null;
  if (!first && !notice) return;

  const fees = (await loadOpenMonthlyFees(service, { tenantId: tenant.id, today })).filter(
    (f) => f.byHand && f.months.includes(month) && openTotal(f) > 0 && personGetsReminders(f.personStatus),
  );
  const toRemind = fees.flatMap((fee) => {
    if (first) return [{ fee, step: first.step }];
    const next = nextMonthlyReminder(today, setting.days, {
      notice,
      first: sentOn(fee.engagementId, "first"),
      second: sentOn(fee.engagementId, "second"),
    });
    return next?.on === today ? [{ fee, step: next.step }] : [];
  });
  if (toRemind.length === 0) return;

  const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
  const due: Array<Due & { step: MonthlyReminderStep }> = [];
  const recipients = await monthlyFeeRecipients(service, tenant.id, toRemind.map(({ fee }) => fee.personId));
  for (const { fee, step } of toRemind) {
    const to = recipients.get(fee.personId);
    if (to) due.push({ fee, to, step });
    else counts.skipped += 1;
  }
  if (due.length === 0) return;
  if (first) {
    await tellStudio(service, tenant, sender, due, { today, month, remindOn: first.on }, counts, deps);
    return;
  }
  for (const one of due) {
    if (Date.now() > stopAt) {
      counts.later += 1;
      continue;
    }
    try {
      await remindFamily(service, tenant, sender, one, { today, month, step: one.step }, counts, deps);
    } catch (err) {
      counts.failed += 1;
      console.error("[monthly-fees] reminder:", one.fee.engagementId, err instanceof Error ? err.message : err);
      await deps.report(err, "monthly-fee-reminders", { engagement_id: one.fee.engagementId });
    }
  }
}

/** Every studio with a month still open. Each on its own: one that fails never stops the others. */
export async function runMonthlyFeeReminders(
  service: Service,
  today: string = studioDate(),
  deps: MonthlyFeeDeps = DEPS,
): Promise<MonthlyFeeCounts> {
  const counts: MonthlyFeeCounts = { studios: 0, notices: 0, reminders: 0, skipped: 0, failed: 0, later: 0 };
  const stopAt = Date.now() + RUN_FOR_MS;
  const plans = await readAll<{ tenant_id: string }>((from, to) =>
    service
      .from("billing_schedules")
      .select("id, tenant_id")
      .eq("status", "active")
      .eq("attempt_count", 0)
      .lte("next_billing_date", today)
      .order("id")
      .range(from, to)
  );
  for (const tenantId of new Set(plans.map((p) => p.tenant_id))) {
    try {
      const tenant = mustRead(
        await service.from("tenants").select(TENANT_COLUMNS).eq("id", tenantId).maybeSingle(),
        "the studio",
      ) as unknown as MonthlyFeeTenant | null;
      if (!tenant) continue;
      counts.studios += 1;
      await runStudioMonthlyFees(service, tenant, today, counts, deps, stopAt);
    } catch (err) {
      counts.failed += 1;
      console.error("[monthly-fees] studio:", tenantId, err instanceof Error ? err.message : err);
      await deps.report(err, "monthly-fee-reminders", { tenant_id: tenantId });
    }
  }
  return counts;
}
