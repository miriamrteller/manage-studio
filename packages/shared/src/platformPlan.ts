/**
 * OpalSwift's own plan for studios (owner, 23 Dec 2026): the one place for its prices, trial and
 * set-up fee. The website and the platform terms state the same numbers (apps/marketing,
 * docs/legal/01-platform-terms §3); change them together.
 *
 * - Monthly: ₪229 a month, billed every month.
 * - Yearly: ₪199 a month, billed as ₪2,388 once a year (saves ₪360).
 * - Set-up: ₪390 once, optional on either plan (owner, 23 Dec 2026: no longer free with yearly).
 * - New self-serve studios get 14 days free, no card needed.
 */

import { studioDate as studioDayOf, studioDayStart } from './studioTime.js';

/** The studio that runs OpalSwift: its Takbull account takes the plan payments (owner, 23 Dec 2026). */
export const PLATFORM_HQ_SUBDOMAIN = 'hq';

/**
 * Trial studios show as leads in HQ (25 Dec 2026), hidden until switched on: false keeps every
 * new trial studio out of HQ's leads, except a sign-up on the private test list
 * (SELF_SERVE_PRIVATE_EMAILS), so the platform owner can see it working first. Turn on with
 * public sign-up. The leads are sent nothing (supabase/functions/_shared/platform-hq-leads.ts).
 */
export const TRIAL_LEADS_IN_HQ = true;

/**
 * Public self-serve sign-up on app.opalswift.com is open (opening release, coordinator 26 Dec
 * 2026: switched on in code, so no dashboard step is needed). The old settings
 * (SELF_SERVE_SIGNUP_ENABLED on provision-studio, VITE_ENABLE_SELF_SERVE_SIGNUP on the web app)
 * still open it on their own, for dev; this opens it everywhere.
 */
export const SELF_SERVE_SIGNUP_OPEN = true;

export type PlanInterval = 'month' | 'year';

export const PLAN_INTERVALS: readonly PlanInterval[] = ['year', 'month'];

/** What one payment of each plan costs, in agorot. */
export const PLAN_PRICE_AGOROT: Readonly<Record<PlanInterval, number>> = { month: 22_900, year: 238_800 };

/** The yearly plan's price per month, shown with its yearly total (never on its own). */
export const PLAN_YEARLY_PER_MONTH_AGOROT = PLAN_PRICE_AGOROT.year / 12;

/** What the yearly plan saves over twelve monthly payments. */
export const PLAN_YEARLY_SAVING_AGOROT = PLAN_PRICE_AGOROT.month * 12 - PLAN_PRICE_AGOROT.year;

/** The optional set-up: a 1-hour session, data moved in, 30 days of email support. */
export const SETUP_FEE_AGOROT = 39_000;

/**
 * Whether set-up and help with a part are on sale (owner, 23 Dec 2026: "the offer is only as an
 * email, not on the site"). Off: no studio can buy them with its plan or later, and the website,
 * terms and plan page don't mention them. Only the private set-up offer email (first
 * SETUP_OFFER_PLACES paying studios, one a week) sells a session. The prices stay, so the code
 * that sells them still works if this is turned on.
 */
export const SETUP_FOR_SALE = false;

/**
 * Help with one part (owner, 23 Dec 2026): a 30-minute video session on one part of getting
 * started, for PLATFORM_HELP_PART_AGOROT a part, instead of the full set-up. Paid with the plan
 * payment, or later on the saved card. Each part is bought once; full set-up covers them all.
 */
export const PLATFORM_HELP_PART_AGOROT = 14_900;
export type HelpPart = 'cards' | 'data' | 'offer';
export const HELP_PARTS: readonly HelpPart[] = ['cards', 'data', 'offer'];

/** The valid, distinct parts in a fixed order (anything else is dropped). */
export function parseHelpParts(value: unknown): HelpPart[] {
  if (!Array.isArray(value)) return [];
  return HELP_PARTS.filter((p) => value.includes(p));
}

/**
 * The most a studio ever pays for help in total (owner, 23 Dec 2026): the full set-up price.
 * Parts cost PLATFORM_HELP_PART_AGOROT each until the total would pass this, so the third part
 * costs only what is left (₪149, ₪149, ₪92), and set-up bought after some parts costs only the
 * rest. All three parts include everything the full set-up does.
 */
export const HELP_TOTAL_CAP_AGOROT = SETUP_FEE_AGOROT;

/**
 * What the next help charge is, given what the studio has already paid for help
 * (`paidForHelpAgorot`, real money only: the server reads it with studio_help_paid_agorot).
 * The part price each, never past HELP_TOTAL_CAP_AGOROT in total; ₪1 a part while prices are
 * not live.
 */
export function helpPartsChargeAgorot(
  parts: readonly HelpPart[],
  opts: { live?: boolean; paidForHelpAgorot?: number } = {},
): number {
  const count = parseHelpParts(parts).length;
  if (!(opts.live ?? PLATFORM_PRICES_LIVE)) return count * PLATFORM_TEST_AMOUNT_AGOROT;
  const left = Math.max(0, HELP_TOTAL_CAP_AGOROT - Math.max(0, opts.paidForHelpAgorot ?? 0));
  return Math.min(count * PLATFORM_HELP_PART_AGOROT, left);
}

/** All three parts: the studio has everything the full set-up includes. */
export function helpPartsMakeFullSetup(parts: readonly HelpPart[]): boolean {
  return parseHelpParts(parts).length === HELP_PARTS.length;
}

/** From two parts on, full set-up is suggested (it costs no more than the rest of the parts). */
export function helpPartsSuggestFullSetup(parts: readonly HelpPart[]): boolean {
  return parseHelpParts(parts).length >= 2;
}

/**
 * The set-up offer (owner, 23 Dec 2026): the first SETUP_OFFER_PLACES studios whose first real
 * plan payment goes through are emailed an offer of set-up for SETUP_OFFER_PRICE_AGOROT, open
 * for SETUP_OFFER_DAYS. A declined or expired place passes to the next paying studio. Never
 * mentioned on the website, the terms or the payment page. The studio picks what the price buys
 * (owner, 23 Dec 2026): the full set-up, or help with one part.
 */
export const SETUP_OFFER_PRICE_AGOROT = 9_900;
export const SETUP_OFFER_PLACES = 3;
export const SETUP_OFFER_DAYS = 7;
/**
 * One session a week (owner, 23 Dec 2026): a new offer goes out only when no other offer is
 * waiting for an answer and none was paid for in the last SETUP_OFFER_GAP_DAYS days.
 */
export const SETUP_OFFER_GAP_DAYS = 7;

/**
 * The set-up offer goes out only while this is on. Owner yes 27 Dec 2026 (wording in
 * launch-checklist/setup-offer-email.md): on. Places go only to self-serve studios whose first
 * plan payment at the real price succeeded (assign_setup_offers), earliest first; a ₪1 test
 * payment never takes a place. While off, no place is given and no offer email or refund goes out.
 */
export const SETUP_OFFER_EMAILS_ON = true;

/** What a studio that already paid the full set-up fee gets back when it takes an offer place. */
export const SETUP_OFFER_REFUND_AGOROT = SETUP_FEE_AGOROT - SETUP_OFFER_PRICE_AGOROT;

/** A yearly plan's renewal reminder goes this many days before the payment (platform terms §3). */
export const YEARLY_RENEWAL_REMINDER_DAYS = 14;

/** What a studio that already paid for help with a part gets back: one part at the offer price. */
export const SETUP_OFFER_PART_REFUND_AGOROT = PLATFORM_HELP_PART_AGOROT - SETUP_OFFER_PRICE_AGOROT;

/** What the offer price buys: the full set-up, or help with one part. */
export type SetupOfferChoice = 'full' | HelpPart;

/** A valid choice, or null. */
export function parseSetupOfferChoice(value: unknown): SetupOfferChoice | null {
  if (value === 'full') return 'full';
  return typeof value === 'string' && (HELP_PARTS as readonly string[]).includes(value) ? (value as HelpPart) : null;
}

/** A new self-serve studio's free trial. */
export const PLATFORM_TRIAL_DAYS = 14;

/**
 * A studio that stops paying is paused in three gentle steps, each this many days after it stopped
 * (owner, 31 Dec 2026, chose "7, 14, 28 days": "first freeze certain admin actions, then all
 * admin, then their clients access", "warn in enough time"). One rule for an ended free trial, a
 * cancelled plan that has run out, and a plan whose card was declined on every try:
 * - newWork: no new clients, classes, projects, imports or group emails. Everything to do with
 *   existing clients and money keeps working.
 * - admin: admin pages show only "Choose a plan" / "Update your card" and "Download your data".
 * - bookings: client pages take no new bookings. Links to pay money already owed always work.
 * Nothing is ever deleted by this, and it all opens again once the studio pays.
 */
export const PAUSE_STEP_DAYS = { newWork: 7, admin: 14, bookings: 28 } as const;
export type PauseStep = keyof typeof PAUSE_STEP_DAYS;
export const PAUSE_STEPS: readonly PauseStep[] = ['newWork', 'admin', 'bookings'];

/** Each step is told this many days before it starts, and again on the day. */
export const PAUSE_WARN_DAYS_BEFORE = 3;
/** A caring check-in this many days after a studio stops paying (owner, 31 Dec 2026: "3 days after payment stops"). */
export const PAUSE_CHECK_IN_DAYS = 3;

/**
 * After a trial ends without a plan, the studio's pages still take bookings for this long: the
 * last pause step (owner, 31 Dec 2026; it was 5 days from 26 Dec). Every text says the date,
 * never the number of days; trial-grace-one-number.test.ts checks that.
 */
export const TRIAL_GRACE_DAYS = PAUSE_STEP_DAYS.bookings;

/**
 * False until OpalSwift's billing launches (with the price on the website): until then every
 * charge is the ₪1 test amount, which the Takbull sandbox allows. Flip it in the launch change.
 */
export const PLATFORM_PRICES_LIVE = true;

/** The test amount charged while prices are not live (and for a studio with no price set). */
export const PLATFORM_TEST_AMOUNT_AGOROT = 100;

/** How many months one payment of the plan pays for. */
/** A real payment (not a ₪1 test): prices are live and it is more than the test amount. */
export function isLivePrice(amountAgorot: number, opts: { live?: boolean } = {}): boolean {
  return (opts.live ?? PLATFORM_PRICES_LIVE) && amountAgorot > PLATFORM_TEST_AMOUNT_AGOROT;
}

/**
 * What set-up bought on its own (after the plan payment) charges: the fee less what the studio
 * already paid for help parts, or ₪1 while not live.
 */
export function setupChargeAgorot(opts: { live?: boolean; paidForHelpAgorot?: number } = {}): number {
  if (!(opts.live ?? PLATFORM_PRICES_LIVE)) return PLATFORM_TEST_AMOUNT_AGOROT;
  return Math.max(0, SETUP_FEE_AGOROT - Math.max(0, opts.paidForHelpAgorot ?? 0));
}

/** What the set-up offer charges: its price, or ₪1 while prices are not live. */
export function setupOfferChargeAgorot(opts: { live?: boolean } = {}): number {
  return (opts.live ?? PLATFORM_PRICES_LIVE) ? SETUP_OFFER_PRICE_AGOROT : PLATFORM_TEST_AMOUNT_AGOROT;
}

export function planMonths(interval: PlanInterval): number {
  return interval === 'year' ? 12 : 1;
}

/** Whether the set-up fee is charged: only when the studio ticks it, on either plan. */
export function setupCharged(_interval: PlanInterval, withSetup: boolean): boolean {
  return withSetup;
}

/** Whether the studio gets the set-up session: when it paid for it. */
export function setupIncluded(_interval: PlanInterval, withSetup: boolean): boolean {
  return withSetup;
}

/**
 * The plan's own price for one payment (no set-up), in agorot. `overrideAgorot` is a price the
 * platform owner set for one studio; otherwise the plan price, or ₪1 while prices are not live.
 */
/**
 * Whether the OpalSwift plan (plan page, trial banner, trial end) may show on the live site:
 * once prices are live, or for a studio the platform owner switched the plan test on for.
 */
export function platformPlanOpen(planTest: boolean, live: boolean = PLATFORM_PRICES_LIVE): boolean {
  return live || planTest;
}

export function planPaymentAgorot(
  interval: PlanInterval,
  opts: { live?: boolean; overrideAgorot?: number | null } = {},
): number {
  if (opts.overrideAgorot != null && opts.overrideAgorot > 0) return opts.overrideAgorot;
  return (opts.live ?? PLATFORM_PRICES_LIVE) ? PLAN_PRICE_AGOROT[interval] : PLATFORM_TEST_AMOUNT_AGOROT;
}

/**
 * The first payment: the plan's price plus the set-up fee, or the help parts, when chosen, less
 * what the studio already paid for its set-up call (`setupCallAgorot`, setupCallCreditAgorot).
 */
export function firstPaymentAgorot(
  interval: PlanInterval,
  withSetup: boolean,
  opts: { live?: boolean; overrideAgorot?: number | null; helpParts?: readonly HelpPart[]; setupCallAgorot?: number | null } = {},
): number {
  const live = opts.live ?? PLATFORM_PRICES_LIVE;
  const setup = setupCharged(interval, withSetup) ? (live ? SETUP_FEE_AGOROT : PLATFORM_TEST_AMOUNT_AGOROT) : 0;
  const help = withSetup ? 0 : helpPartsChargeAgorot(opts.helpParts ?? [], { live });
  const plan = planPaymentAgorot(interval, opts);
  return plan - setupCallCreditAgorot(plan, opts.setupCallAgorot) + setup + help;
}

/** A first plan payment never goes below this, however much was paid for the set-up call. */
export const LEAST_PLAN_PAYMENT_AGOROT = 500;

/**
 * What comes off the first plan payment for a set-up call the studio paid for: all of it, unless
 * the plan costs less (setup_call_credit_for says what was paid and is still kept).
 */
export function setupCallCreditAgorot(planAgorot: number, paidAgorot: number | null | undefined): number {
  return Math.min(Math.max(0, Number(paidAgorot) || 0), Math.max(0, planAgorot - LEAST_PLAN_PAYMENT_AGOROT));
}

function parseDay(day: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!m) throw new Error(`not a day: ${day}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function isoDay(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "YYYY-MM-DD" plus whole months, kept on the same day of the month (31 Jan + 1 → 28/29 Feb). */
export function addMonthsToDay(day: string, months: number): string {
  const [y, m, d] = parseDay(day);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return isoDay(year, month, Math.min(d, last));
}

/** "YYYY-MM-DD" plus days. */
export function addDaysToDay(day: string, days: number): string {
  const [y, m, d] = parseDay(day);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return isoDay(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** The first day of that day's month: the label of the period a payment is for. */
export function monthOfDay(day: string): string {
  const [y, m] = parseDay(day);
  return isoDay(y, m, 1);
}

/**
 * When a plan bought today starts: today, or the day the free trial ends if that is later, so no
 * free day is lost. Days are Israel calendar days ("YYYY-MM-DD").
 */
export function planStartDay(today: string, trialEndDay: string | null): string {
  return trialEndDay && trialEndDay > today ? trialEndDay : today;
}

/** The next payment after a paid period that started on `startDay`. */
export function nextPaymentDay(startDay: string, interval: PlanInterval): string {
  return addMonthsToDay(startDay, planMonths(interval));
}

/**
 * The next charge after a plan payment: one period after the period it paid for, but never on or
 * before the day it was paid. So a studio that comes back after a pause pays at most one period
 * (the one it owed), and is then billed again one period after that day; the months it was paused
 * are never charged (owner, 31 Dec 2026: "the outstanding bill should not be more than 1 month").
 */
export function nextChargeAfterPayment(periodNext: string, paidOn: string, interval: PlanInterval): string {
  return periodNext > paidOn ? periodNext : nextPaymentDay(paidOn, interval);
}

/** Whole days left in a trial ending at `trialEndsAt` (0 once it has ended). */
export function trialDaysLeft(trialEndsAt: string | Date, now: Date = new Date()): number {
  const end = typeof trialEndsAt === 'string' ? Date.parse(trialEndsAt) : trialEndsAt.getTime();
  return Math.max(0, Math.ceil((end - now.getTime()) / 86_400_000));
}

/** The last day founders are free (owner decision; FOUNDER_FREE_UNTIL in platform-billing-charge.ts is the day after). */
const FOUNDER_LAST_FREE_DAY = '2026-12-31';

/**
 * A saved-card plan charge is tried on its due date and these many days later (the 1st, 2nd and
 * 3rd try). After the last one fails, the plan stops (planEndedOn), as a cancelled plan does.
 */
export const PLAN_RETRY_DAYS: readonly number[] = [0, 3, 7];

/** The day of the last try for a payment due on `dueDay`. */
export function lastPlanTryDay(dueDay: string): string {
  return addDaysToDay(dueDay, PLAN_RETRY_DAYS[PLAN_RETRY_DAYS.length - 1]);
}

/** The day of try number `failedSoFar + 1` for a payment due on `dueDay`, or null after the last. */
export function nextPlanTryDay(dueDay: string, failedSoFar: number): string | null {
  const offset = PLAN_RETRY_DAYS[Math.max(0, failedSoFar)];
  return offset === undefined ? null : addDaysToDay(dueDay, offset);
}

/** What tells whether a plan has stopped (my_studio_subscription's columns). */
export interface PlanEndFacts {
  cancel_at_period_end?: boolean | null;
  next_charge_on?: string | null;
  founder?: boolean | null;
  free_until?: string | null;
  failed_attempts?: number | null;
}

/** Why a plan stopped: cancelled and run out, or every try to charge it failed. */
export type PlanEndReason = 'cancelled' | 'unpaid';

/** Every try to charge the payment due on next_charge_on has failed. */
function triesUsedUp(s: PlanEndFacts): boolean {
  return (Number(s.failed_attempts) || 0) >= PLAN_RETRY_DAYS.length;
}

/**
 * The last day of a plan that stopped ("YYYY-MM-DD"), once that day is over; null while the plan
 * runs. One rule for every studio that isn't paying (owner, 31 Dec 2026):
 * - cancelled: the day the plan page promised ("Your plan runs until 31 January");
 * - unpaid: every try to charge it failed; the day of the last try (PLAN_RETRY_DAYS).
 * Never before free time OpalSwift gave the studio is over. A saved card is not a plan: it stays
 * saved after a plan ends. private.studio_plan_ended_on in the database is the same rule;
 * plan-ended-one-rule.test.ts and the database test hold them together.
 */
export function planEndedOn(s: PlanEndFacts, now: Date = new Date()): string | null {
  const reason = planEndReason(s);
  if (!reason || !s.next_charge_on) return null;
  const due = s.next_charge_on.slice(0, 10);
  const days = [reason === 'unpaid' ? lastPlanTryDay(due) : due, s.free_until, s.founder ? FOUNDER_LAST_FREE_DAY : null];
  const last = days.filter((d): d is string => !!d).map((d) => d.slice(0, 10)).sort().pop() as string;
  return last < studioDayOf(now) ? last : null;
}

/** Why the plan would stop (whether or not that day has come): cancelled wins over unpaid. */
export function planEndReason(s: PlanEndFacts): PlanEndReason | null {
  if (!s.next_charge_on) return null;
  if (s.cancel_at_period_end) return 'cancelled';
  return triesUsedUp(s) ? 'unpaid' : null;
}

/** After a plan ends, client pages take bookings through this day (TRIAL_GRACE_DAYS, as after a trial). */
export function lastBookingDayAfterPlan(endedOn: string): string {
  return addDaysToDay(endedOn, TRIAL_GRACE_DAYS);
}

/**
 * Where a studio stands with paying for OpalSwift (owner, 23 Dec 2026 "Ask admins for a plan";
 * steps owner, 31 Dec 2026, PAUSE_STEP_DAYS):
 * - "open": no trial end date (studios OpalSwift set up), or a plan is running.
 * - "trial": free time is running.
 * - "unpaid": the free trial or the plan has stopped, less than PAUSE_STEP_DAYS.newWork ago.
 *   Everything works; a friendly note says what happens next.
 * - "limited": as "unpaid", but no new clients, classes, projects, imports or group emails.
 * - "ended": admin pages show only Choose a plan (or Update your card) and Download your data;
 *   client pages still take bookings.
 * - "bookings_closed": as "ended", and client pages take no new bookings. Links to pay money
 *   already owed always keep working.
 */
export type TrialAccess = 'open' | 'trial' | 'unpaid' | 'limited' | 'ended' | 'bookings_closed';

/** The moment a studio stopped paying (ms): the trial's end, or the day after its plan's last day. */
export function stoppedPayingAt(s: { trialEndsAt: string | null; planEndedOn?: string | null }): number | null {
  const trial = s.trialEndsAt ? Date.parse(s.trialEndsAt) : null;
  const plan = s.planEndedOn ? Date.parse(studioDayStart(addDaysToDay(s.planEndedOn, 1))) : null;
  if (trial === null && plan === null) return null;
  return Math.max(trial ?? 0, plan ?? 0);
}

/** When each pause step starts (ISO), for a studio that stopped paying at `stoppedAt` (ms). */
export function pauseStepStarts(stoppedAt: number): Record<PauseStep, string> {
  const at = (days: number) => new Date(stoppedAt + days * 86_400_000).toISOString();
  return { newWork: at(PAUSE_STEP_DAYS.newWork), admin: at(PAUSE_STEP_DAYS.admin), bookings: at(PAUSE_STEP_DAYS.bookings) };
}

export function trialAccess(
  s: { trialEndsAt: string | null; bookingsCloseAt?: string | null; hasPlan: boolean; planEndedOn?: string | null },
  now: Date = new Date(),
): TrialAccess {
  if (s.hasPlan && !s.planEndedOn) return 'open';
  if (!s.trialEndsAt && !s.planEndedOn) return 'open';
  const t = now.getTime();
  if (s.trialEndsAt && Date.parse(s.trialEndsAt) > t) return 'trial';
  const stopped = stoppedPayingAt(s) as number;
  const steps = pauseStepStarts(stopped);
  if (t < Date.parse(steps.newWork)) return 'unpaid';
  if (t < Date.parse(steps.admin)) return 'limited';
  const trialClose = !s.trialEndsAt ? 0
    : Date.parse(s.bookingsCloseAt ? s.bookingsCloseAt : bookingsCloseAfterTrial(s.trialEndsAt));
  const planClose = !s.planEndedOn ? 0 : Date.parse(studioDayStart(addDaysToDay(lastBookingDayAfterPlan(s.planEndedOn), 1)));
  return Math.max(trialClose, planClose) > t ? 'ended' : 'bookings_closed';
}

/** No new clients, classes, projects, imports or group emails (the first pause step and later). */
export function newWorkPaused(access: TrialAccess): boolean {
  return access === 'limited' || access === 'ended' || access === 'bookings_closed';
}

/** When new bookings pause for a trial that ends at `trialEndsAt` with no plan. */
export function bookingsCloseAfterTrial(trialEndsAt: string): string {
  return new Date(Date.parse(trialEndsAt) + TRIAL_GRACE_DAYS * 86_400_000).toISOString();
}

/** "3 more months": how much free time the platform owner's button gives a studio. */
export const FREE_UNTIL_MONTHS = 3;

/**
 * The day "3 more months" fills in (yyyy-mm-dd): from today for a studio on its ordinary trial, or
 * from its last free day for one that already has longer.
 */
export function moreFreeUntil(today: string, freeUntil: string): string {
  const from = freeUntil > addDaysToDay(today, PLATFORM_TRIAL_DAYS) ? freeUntil : today;
  return addMonthsToDay(from, FREE_UNTIL_MONTHS);
}

// ── January launch offer (owner, approved for launch 31 Dec 2026) ─────────────────────────────

/**
 * The January launch offer: a lower monthly price for studios that start their free trial by
 * 31 January 2027, kept for JOINING_PRICE_MONTHS from the first payment, then the normal monthly
 * price (with an email JOINING_PRICE_REMINDER_DAYS before). The same studios may instead take
 * founding annual: FOUNDING_ANNUAL_AGOROT for year 1, then the normal yearly price. The price is
 * set by the Israel day the studio starts its free trial; a studio that cancels and comes back
 * gets the offer of the day it comes back. Each row runs to the end of its `lastDay` (Israel
 * time). After the last row, the normal price. The website card
 * (apps/marketing/public/joining-price.js) and the terms read the same rows.
 */
export interface JoiningPriceStep {
  /** The last Israel day this price is given (yyyy-mm-dd). */
  lastDay: string;
  /** The monthly price, in agorot. */
  monthlyAgorot: number;
  /** The first year paid at once, in agorot. Left out: founding annual (FOUNDING_ANNUAL_AGOROT). */
  yearAgorot?: number;
}

export const JOINING_PRICES: readonly JoiningPriceStep[] = [
  { lastDay: '2027-01-31', monthlyAgorot: 14_900 },
];

/** First 3 monthly payments at the launch price, then the normal monthly price. */
export const JOINING_PRICE_MONTHS = 3;

/** Founding annual, year 1, for trials started by FOUNDING_ANNUAL_LAST_DAY. Renews at PLAN_PRICE_AGOROT.year. */
export const FOUNDING_ANNUAL_AGOROT = 178_800;

/** Last Israel day a trial may start and still take founding annual (same window as the monthly launch offer). */
export const FOUNDING_ANNUAL_LAST_DAY = '2027-01-31';

/** Founding annual shown as a monthly equivalent (never charged on its own). */
export const FOUNDING_ANNUAL_PER_MONTH_AGOROT = FOUNDING_ANNUAL_AGOROT / 12;

/** The email that the joining price ends goes this many days before (same as the yearly reminder). */
export const JOINING_PRICE_REMINDER_DAYS = YEARLY_RENEWAL_REMINDER_DAYS;

/** The joining price on an Israel day (yyyy-mm-dd), or null once the last one has ended. */
export function joiningPriceOn(
  day: string,
  steps: readonly JoiningPriceStep[] = JOINING_PRICES,
): JoiningPriceStep | null {
  return steps.find((s) => day <= s.lastDay) ?? null;
}

/** The day after a step's last day: when the price goes up. */
export function joiningPriceRisesOn(step: JoiningPriceStep): string {
  return addDaysToDay(step.lastDay, 1);
}

/**
 * The Israel day that sets a studio's joining price: the day its free trial started, for its first
 * plan; the day it pays, for a studio coming back after a plan it had before. A studio given more
 * free time (platform_set_free_until) goes by the trial end it signed up with.
 */
export function joiningPriceDay(s: {
  today: string;
  trialEndsAt: string | null;
  signupTrialEndsAt?: string | null;
  hadPlanBefore: boolean;
}): string {
  const signupEnd = s.signupTrialEndsAt ?? s.trialEndsAt;
  if (s.hadPlanBefore || !signupEnd) return s.today;
  const trialEnd = new Date(Date.parse(signupEnd));
  const start = new Date(trialEnd.getTime() - PLATFORM_TRIAL_DAYS * 86_400_000);
  const startDay = studioDayOf(start);
  return startDay < s.today ? startDay : s.today;
}

/**
 * The first normal payment after a launch offer: JOINING_PRICE_MONTHS on for monthly, 12 months
 * on for founding annual.
 */
export function joiningPriceEndsOn(firstPeriodStart: string, interval: PlanInterval = 'month'): string {
  return addMonthsToDay(firstPeriodStart, interval === 'year' ? 12 : JOINING_PRICE_MONTHS);
}

/**
 * The first-payment override for a studio on the launch offer or with a founder place: its monthly
 * price, or its first year at once for a yearly plan. Null when the studio is not on the offer.
 */
export function launchOfferOverrideAgorot(interval: PlanInterval, joining: JoiningPriceStep | null): number | null {
  if (!joining) return null;
  return interval === 'year' ? launchYearAgorot(joining) : joining.monthlyAgorot;
}

/** The first year at once on this price: a founder place's own, or founding annual. */
export function launchYearAgorot(joining: JoiningPriceStep): number {
  return joining.yearAgorot ?? FOUNDING_ANNUAL_AGOROT;
}

/**
 * What a studio's saved plan charges on `chargeDay`: the interval and the price set for that
 * studio. A launch offer runs until `joiningPriceUntil` (monthly launch or founding annual);
 * from that day the normal price (`joiningEnded` asks the caller to clear it on the subscription).
 */
export function savedPlanCharge(
  sub: {
    billingInterval: PlanInterval | null;
    pendingInterval?: PlanInterval | null;
    monthlyAmountAgorot: number | null;
    joiningPriceUntil?: string | null;
  },
  chargeDay: string,
): { interval: PlanInterval; overrideAgorot: number | null; joiningEnded: boolean } {
  const override = Number(sub.monthlyAmountAgorot) > 0 ? Number(sub.monthlyAmountAgorot) : null;
  const chosen: PlanInterval = (sub.pendingInterval ?? sub.billingInterval) === 'year' ? 'year' : 'month';
  if (!sub.joiningPriceUntil) return { interval: chosen, overrideAgorot: override, joiningEnded: false };
  if (chargeDay >= sub.joiningPriceUntil) return { interval: chosen, overrideAgorot: null, joiningEnded: true };
  const running: PlanInterval = sub.billingInterval === 'year' ? 'year' : 'month';
  return { interval: running, overrideAgorot: override, joiningEnded: false };
}

/**
 * The joining price a studio pays if it chooses a plan today, or null (prices not live yet, a
 * price the platform owner set for this studio, or no joining price left). The plan page and the
 * "Pay" handler both use this, so they always show and charge the same amount.
 */
export function studioJoiningPrice(
  s: {
    today: string;
    trialEndsAt: string | null;
    signupTrialEndsAt?: string | null;
    hadPlanBefore: boolean;
    monthlyAmountAgorot: number | null;
    joiningPriceUntil: string | null;
    /** The monthly price of the founder place this studio holds (PrivateOffer). */
    privateMonthlyAgorot?: number | null;
  },
  opts: { live?: boolean; steps?: readonly JoiningPriceStep[] } = {},
): JoiningPriceStep | null {
  if (!(opts.live ?? PLATFORM_PRICES_LIVE)) return null;
  if (!s.joiningPriceUntil && Number(s.monthlyAmountAgorot) > 0) return null;
  const joining = joiningPriceOn(joiningPriceDay(s), opts.steps);
  const own = Number(s.privateMonthlyAgorot);
  // A founder price is a joining price of its own: first plan only, and never dearer than the public one.
  if (own > 0 && !s.hadPlanBefore && own < (joining?.monthlyAgorot ?? PLAN_PRICE_AGOROT.month)) {
    return { lastDay: s.today, monthlyAgorot: own, yearAgorot: founderYearAgorot(own) };
  }
  return joining;
}

/** A launch offer still running on `today` (yyyy-mm-dd). */
export function joiningPriceRuns(joiningPriceUntil: string | null | undefined, today: string): boolean {
  return !!joiningPriceUntil && today < joiningPriceUntil;
}

// ── Founder places (owner, 28 and 29 Dec 2026) ──────────────────────────────────────────────

/**
 * What a founder code gives: a lower price that works like a joining price (JOINING_PRICE_MONTHS
 * monthly payments, or the whole first year at once, then the normal price). The code belongs to
 * one email address. The price is the platform owner's data (Platform → Billing), read with
 * private_offer_by_code, my_private_offer and private_offer_for_studio: never in code.
 */
export interface PrivateOffer {
  monthly_agorot: number;
  /** Sign-up page only: the place includes a free set-up call. */
  free_call?: boolean;
  /** The soft step shown with it (founderShownStep); null: the default step. */
  step_agorot?: number | null;
  step_months?: number | null;
}

/** The first year at once with a founder place: 12 times its monthly price. */
export function founderYearAgorot(monthlyAgorot: number): number {
  return monthlyAgorot * 12;
}

/** The sign-up link's parameter that carries a private code: /create-studio?offer=CODE. */
export const PRIVATE_OFFER_PARAM = 'offer';

/** Platform → Billing ?founder_email=: Founder places opens with this address filled in (HQ's new-studio alert). */
export const FOUNDER_EMAIL_PARAM = 'founder_email';

/** The code kept on a new sign-up's account, for an email link opened on another device. */
export const PRIVATE_OFFER_METADATA_KEY = 'private_offer_code';

/** A typed or linked code in the form it is stored in, or null when it can't be one. */
export function parsePrivateCode(value: unknown): string | null {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return code.length >= 6 && code.length <= 40 && /^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(code) ? code : null;
}

/** A new founder code starts with this (newBookingCode in bookingLink.ts). */
export const FOUNDER_CODE_PREFIX = 'FOUNDER';

/** How long a founder code can be used for, unless the owner picks another last day. */
export const FOUNDER_CODE_DAYS = 14;

// ── A founder's next price (owner, 29 Dec 2026: "decide near the end, offer soft step up") ─────

/** Days before a founder price ends that the platform owner is asked to choose the next price. */
export const FOUNDER_OWNER_REMINDER_DAYS = 30;

/**
 * The soft step used when the owner hasn't chosen by the time the founder must be told, and the
 * Founders page has no step saved: the public launch monthly price, for JOINING_PRICE_MONTHS.
 */
export const FOUNDER_SOFT_STEP_DEFAULT = {
  agorot: JOINING_PRICES[0].monthlyAgorot,
  months: JOINING_PRICE_MONTHS,
} as const;

/** What comes after a founder price. agorot null: the normal price from then on. */
export interface FounderNextPrice {
  agorot: number | null;
  months: number | null;
  /** After `months`, ask the owner again instead of moving to the normal price. */
  ask: boolean;
}

/**
 * A next price as it may be charged: never above the normal monthly price (what founders are
 * told when they join), and a price with no length or at the normal price is just the normal price.
 */
export function founderNextPrice(p: FounderNextPrice): FounderNextPrice {
  const agorot = Number(p.agorot);
  const months = Number(p.months);
  if (!(agorot > 0) || agorot >= PLAN_PRICE_AGOROT.month || !(months >= 1)) return { agorot: null, months: null, ask: false };
  return { agorot, months, ask: p.ask === true };
}

/** The soft step: the owner's saved step, else FOUNDER_SOFT_STEP_DEFAULT; then the normal price. */
export function founderSoftStep(saved: { step_agorot: number | null; step_months: number | null } | null): FounderNextPrice {
  return founderNextPrice({
    agorot: saved?.step_agorot ?? FOUNDER_SOFT_STEP_DEFAULT.agorot,
    months: saved?.step_months ?? FOUNDER_SOFT_STEP_DEFAULT.months,
    ask: false,
  });
}

/** Once a founder was told a next price, a new one is allowed only if it is lower (or the same for longer). */
export function founderPriceChangeAllowed(told: FounderNextPrice | null, next: FounderNextPrice): boolean {
  if (!told) return true;
  const was = founderNextPrice(told);
  const now = founderNextPrice(next);
  const price = (p: FounderNextPrice) => p.agorot ?? PLAN_PRICE_AGOROT.month;
  if (price(now) !== price(was)) return price(now) < price(was);
  return now.agorot != null && Number(now.months) >= Number(was.months);
}

export interface FounderPriceState {
  monthlyAmountAgorot: number | null;
  joiningPriceUntil: string | null;
  founderPriceAsk: boolean;
  nextPrice: FounderNextPrice;
  /** The joining_price_until the founder was emailed their next price for. */
  nextPriceToldFor: string | null;
}

/**
 * Pure: a founder's price at a monthly charge on or after their founder price ends, or null when
 * it isn't a founder price ending (the joining price rule applies). Never a price they weren't told:
 * - told: the next price starts (for its months, then the normal price or another choice), or the
 *   normal price;
 * - not told (the email didn't go): the current price runs one more month and the email goes first.
 */
export function founderPriceAtCharge(
  s: FounderPriceState,
  chargeDay: string,
): { overrideAgorot: number | null; joiningPriceUntil: string | null; monthlyAmountAgorot: number | null; founderPriceAsk: boolean; clearNext: boolean } | null {
  if (!s.founderPriceAsk || !s.joiningPriceUntil || chargeDay < s.joiningPriceUntil) return null;
  if (s.nextPriceToldFor !== s.joiningPriceUntil) {
    return {
      overrideAgorot: s.monthlyAmountAgorot,
      monthlyAmountAgorot: s.monthlyAmountAgorot,
      joiningPriceUntil: addMonthsToDay(s.joiningPriceUntil, 1),
      founderPriceAsk: true,
      clearNext: false,
    };
  }
  const next = founderNextPrice(s.nextPrice);
  if (next.agorot == null) {
    return { overrideAgorot: null, monthlyAmountAgorot: null, joiningPriceUntil: null, founderPriceAsk: false, clearNext: true };
  }
  return {
    overrideAgorot: next.agorot,
    monthlyAmountAgorot: next.agorot,
    joiningPriceUntil: addMonthsToDay(s.joiningPriceUntil, Number(next.months)),
    founderPriceAsk: next.ask,
    clearNext: true,
  };
}

/**
 * The step a monthly founder sees before paying (owner, 29 Dec 2026: "real price needs to be
 * transparent"): their price, then this for its months, then the normal price.
 */
export function founderShownStep(offer: { step_agorot?: number | null; step_months?: number | null } | null): FounderNextPrice {
  return founderSoftStep({ step_agorot: offer?.step_agorot ?? null, step_months: offer?.step_months ?? null });
}
