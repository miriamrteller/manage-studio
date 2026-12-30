/**
 * Short how-to emails from OpalSwift to its studios (owner, 29 Dec 2026): when each one goes, who
 * gets it (the emails themselves: studioTipEmail.ts). The hourly run-idea-steps job sends them
 * (supabase/functions/_shared/studio-tips.ts); Platform > Emails to studios shows and changes them.
 * Both ask studioEmailState(), so the page always shows what the job will do. Pure.
 */
import { isAutoEmailRestDay } from './autoEmails.js';
import { profileFromTenant } from './config/studio-profile.js';
import {
  buildSetupRows,
  EMPTY_FACTS,
  openRows,
  parseSetupFirst,
  setupFlavour,
  setupRowKey,
  type SetupFacts,
  type SetupFirstAnswer,
  type SetupRowId,
} from './setupChecklist.js';
import { addStudioDays, studioDate, studioDateAndHour } from './studioTime.js';

/** In the order they go when two are due (studioTipsInOrder): one email a day at most. */
export const STUDIO_TIPS = ['excel_import', 'lead_forms', 'setup_left', 'card_payments'] as const;
export type StudioTip = (typeof STUDIO_TIPS)[number];

export function isStudioTip(value: unknown): value is StudioTip {
  return (STUDIO_TIPS as readonly unknown[]).includes(value);
}

/**
 * When an email goes: this many days after the studio joined (Card payments: after its first payment
 * for a plan), from this hour (Israel time).
 */
export interface StudioEmailSetting {
  enabled: boolean;
  days: number;
  hour: number;
}

export const STUDIO_EMAIL_DEFAULTS: Record<StudioTip, StudioEmailSetting> = {
  excel_import: { enabled: true, days: 1, hour: 9 },
  lead_forms: { enabled: true, days: 3, hour: 9 },
  setup_left: { enabled: true, days: 7, hour: 9 },
  card_payments: { enabled: true, days: 1, hour: 9 },
};

/** The same limits as the checks on platform_studio_emails. */
export const STUDIO_EMAIL_LIMITS = { maxDays: 60, minHour: 7, maxHour: 20 } as const;

/**
 * Studios that were already open when the emails started (owner, 29 Dec 2026) get them on these
 * days instead: one email a week, starting with Lead forms. Card payments started on its day, so no
 * studio gets it earlier.
 */
export const OPEN_STUDIOS_JOINED_BEFORE = '2027-01-01';
export const OPEN_STUDIOS_DAYS: Record<StudioTip, string> = {
  lead_forms: '2027-01-04',
  excel_import: '2027-01-11',
  setup_left: '2027-01-18',
  card_payments: '2027-01-25',
};

/** Days after joining that a studio's answer to "What would help you most first?" changes. */
const DAYS_BY_ANSWER: Partial<Record<SetupFirstAnswer, Partial<Record<StudioTip, number>>>> = {
  leads: { lead_forms: 1, excel_import: 3 },
  paid: { card_payments: 1, excel_import: 3, lead_forms: 5 },
};

/** Pure: the order one studio gets the emails in when several are due: the ones its answer brings forward go first. */
export function studioTipsInOrder(first: string | null): StudioTip[] {
  const answer = parseSetupFirst(first);
  const sooner: Partial<Record<StudioTip, number>> = (answer && DAYS_BY_ANSWER[answer]) ?? {};
  const place = (tip: StudioTip) => sooner[tip] ?? STUDIO_EMAIL_LIMITS.maxDays + 1;
  return [...STUDIO_TIPS].sort((a, b) => place(a) - place(b));
}

/** An email that is this many days late (switched off, or the job was down) isn't sent any more. */
const LATE_AFTER_DAYS = 7;
/** No email goes out from this hour until the next day. */
const EVENING_HOUR = 21;

/** What the owner saved (platform_studio_emails) over the defaults. */
export function studioEmailSettings(
  rows: ReadonlyArray<{ tip: string; enabled: boolean; send_days: number; send_hour: number }>,
): Record<StudioTip, StudioEmailSetting> {
  const settings = { ...STUDIO_EMAIL_DEFAULTS };
  for (const row of rows) {
    if (isStudioTip(row.tip)) settings[row.tip] = { enabled: row.enabled, days: row.send_days, hour: row.send_hour };
  }
  return settings;
}

/** One studio as studio_email_facts() gives it. */
export interface StudioEmailFacts {
  tenant_id: string;
  name: string;
  subdomain: string | null;
  custom_domain: string | null;
  joined_at: string;
  admin_email: string | null;
  admin_name: string | null;
  language: string | null;
  tips_on: boolean;
  is_open: boolean;
  shared_lead: boolean;
  /** The emails it already got, and when. */
  sent: Record<string, string>;
  /** Of those, the ones that may not have arrived, and how each ended. */
  not_delivered: Record<string, string>;
  /** What the setup guide ticks itself from, and what the studio chose in it. */
  setup: StudioSetupRow;
}

/** private.studio_setup_facts(), as the database gives it. */
export interface StudioSetupRow {
  skin: string | null;
  payment_flow: string | null;
  teaches_classes: boolean | null;
  client_booking: boolean | null;
  first: string | null;
  skipped: string[];
  has_logo: boolean;
  clients: number;
  money_imports: number;
  levels: number;
  seasons: number;
  offerings: number;
  enrolments: number;
  leads: number;
  quotes: number;
  legal_published: boolean;
  online_payments: boolean;
  /** The studio wrote how clients pay it. */
  pay_words: boolean;
  payments_connected: boolean;
  /** Card payments through Takbull are asked for, on the way or on. */
  cards_asked: boolean;
  /** When its first payment for an OpalSwift plan went through. */
  plan_first_paid_at: string | null;
}

/** The setup guide's steps still to do, exactly as the studio sees them, with their wording's name. */
export function setupStepsLeft(setup: StudioSetupRow): Array<{ id: SetupRowId; key: string }> {
  const profile = profileFromTenant(setup);
  const facts: SetupFacts = {
    ...EMPTY_FACTS,
    hasLogo: setup.has_logo,
    clients: setup.clients,
    moneyImports: setup.money_imports,
    levels: setup.levels,
    seasons: setup.seasons,
    offerings: setup.offerings,
    enrolments: setup.enrolments,
    leads: setup.leads,
    quotes: setup.quotes,
    legalPublished: setup.legal_published,
    onlinePayments: setup.online_payments === true,
    paymentsReady: setup.online_payments === true || setup.pay_words,
    paymentsConnected: setup.online_payments === true && setup.payments_connected,
  };
  const modes = { classes: profile.teachesClasses, projects: profile.paymentFlow !== 'recurring', appointments: profile.clientBooking };
  const flavour = setupFlavour(setup.skin);
  return openRows(buildSetupRows(facts, modes, parseSetupFirst(setup.first)), setup.skipped).map(({ id }) => ({ id, key: setupRowKey(id, flavour) }));
}

/** The studio already does what the email shows, so it isn't sent. */
function alreadyDone(tip: StudioTip, studio: StudioEmailFacts, openAlready: boolean): boolean {
  switch (tip) {
    case 'excel_import':
      return studio.setup.clients > 0;
    case 'lead_forms':
      // Every studio already open gets this one (owner, 29 Dec 2026).
      return !openAlready && studio.shared_lead;
    case 'setup_left':
      return setupStepsLeft(studio.setup).length === 0;
    case 'card_payments':
      // The email is about YPay, so not for a studio whose cards go through Takbull.
      return studio.setup.cards_asked || (studio.setup.online_payments === true && studio.setup.payments_connected);
  }
}

/**
 * sent         it got the email (day: when)
 * bounced      the address takes no email
 * unsure       no answer came from the email service, so it may not have arrived
 * off          the owner switched this email off
 * studio_off   the studio switched tips off
 * no_admin     nobody to send it to
 * not_open     the studio's trial or plan ended
 * already_done it already does what the email shows
 * late         its day passed over a week ago
 * not_paying   it goes once the studio pays for a plan (Card payments)
 * waiting      it goes on `day`
 * due          it goes now
 */
export type StudioEmailState =
  | { state: 'off' | 'studio_off' | 'no_admin' | 'not_open' | 'already_done' | 'late' | 'not_paying' }
  | { state: 'sent' | 'bounced' | 'unsure' | 'waiting' | 'due'; day: string };

/** Pure: the next day an email may go, from this one on (never Shabbat or a holiday). */
export function nextStudioEmailDay(day: string): string {
  let next = day;
  while (isAutoEmailRestDay(next)) next = addStudioDays(next, 1);
  return next;
}

/**
 * The days an email could go, the first that isn't long past wins: the day its answer gives and the
 * usual day (an answer can come later than its own day). Card payments: the answer's day and the
 * day after the first plan payment, or none yet.
 */
function daysItCouldGo(tip: StudioTip, setting: StudioEmailSetting, studio: StudioEmailFacts, openAlready: boolean): string[] {
  const joined = studioDate(new Date(studio.joined_at));
  const answer = parseSetupFirst(studio.setup.first);
  const sooner = answer && DAYS_BY_ANSWER[answer]?.[tip];
  if (tip !== 'card_payments') {
    if (openAlready) return [OPEN_STUDIOS_DAYS[tip]];
    return [...(sooner ? [addStudioDays(joined, sooner)] : []), addStudioDays(joined, setting.days)];
  }
  const paidAt = studio.setup.plan_first_paid_at;
  return [
    ...(sooner ? [addStudioDays(joined, sooner)] : []),
    ...(paidAt ? [addStudioDays(studioDate(new Date(paidAt)), setting.days)] : []),
  ].map((day) => (day < OPEN_STUDIOS_DAYS.card_payments ? OPEN_STUDIOS_DAYS.card_payments : day));
}

/** Pure: where one studio stands with one email at this moment. */
export function studioEmailState(tip: StudioTip, setting: StudioEmailSetting, studio: StudioEmailFacts, now: Date): StudioEmailState {
  const sentAt = studio.sent[tip];
  if (sentAt) {
    const ended = studio.not_delivered[tip];
    return { state: !ended ? 'sent' : ended === 'bounced' ? 'bounced' : 'unsure', day: studioDate(new Date(sentAt)) };
  }
  if (!setting.enabled) return { state: 'off' };
  if (!studio.tips_on) return { state: 'studio_off' };
  if (!studio.admin_email) return { state: 'no_admin' };
  if (!studio.is_open) return { state: 'not_open' };

  const joined = studioDate(new Date(studio.joined_at));
  const openAlready = joined < OPEN_STUDIOS_JOINED_BEFORE;
  if (alreadyDone(tip, studio, openAlready)) return { state: 'already_done' };

  const { date: today, hour } = studioDateAndHour(now);
  const days = daysItCouldGo(tip, setting, studio, openAlready).map(nextStudioEmailDay);
  const day = days.find((d) => today <= addStudioDays(d, LATE_AFTER_DAYS));
  if (!day) return { state: tip === 'card_payments' && !studio.setup.plan_first_paid_at ? 'not_paying' : 'late' };
  if (today < day) return { state: 'waiting', day };
  if (isAutoEmailRestDay(today)) return { state: 'waiting', day: nextStudioEmailDay(today) };
  if (hour < setting.hour) return { state: 'waiting', day: today };
  // One email a day: another one that went today makes this one wait.
  const sentToday = Object.values(studio.sent).some((at) => studioDate(new Date(at)) === today);
  if (hour >= EVENING_HOUR || sentToday) return { state: 'waiting', day: nextStudioEmailDay(addStudioDays(today, 1)) };
  return { state: 'due', day: today };
}
