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
/** The studio that runs OpalSwift: its Takbull account takes the plan payments (owner, 23 Dec 2026). */
export declare const PLATFORM_HQ_SUBDOMAIN = "hq";
/**
 * Trial studios show as leads in HQ (25 Dec 2026), hidden until switched on: false keeps every
 * new trial studio out of HQ's leads, except a sign-up on the private test list
 * (SELF_SERVE_PRIVATE_EMAILS), so the platform owner can see it working first. Turn on with
 * public sign-up. The leads are sent nothing (supabase/functions/_shared/platform-hq-leads.ts).
 */
export declare const TRIAL_LEADS_IN_HQ = true;
/**
 * Public self-serve sign-up on app.opalswift.com is open (opening release, coordinator 26 Dec
 * 2026: switched on in code, so no dashboard step is needed). The old settings
 * (SELF_SERVE_SIGNUP_ENABLED on provision-studio, VITE_ENABLE_SELF_SERVE_SIGNUP on the web app)
 * still open it on their own, for dev; this opens it everywhere.
 */
export declare const SELF_SERVE_SIGNUP_OPEN = true;
export type PlanInterval = 'month' | 'year';
export declare const PLAN_INTERVALS: readonly PlanInterval[];
/** What one payment of each plan costs, in agorot. */
export declare const PLAN_PRICE_AGOROT: Readonly<Record<PlanInterval, number>>;
/** The yearly plan's price per month, shown with its yearly total (never on its own). */
export declare const PLAN_YEARLY_PER_MONTH_AGOROT: number;
/** What the yearly plan saves over twelve monthly payments. */
export declare const PLAN_YEARLY_SAVING_AGOROT: number;
/** The optional set-up: a 1-hour session, data moved in, 30 days of email support. */
export declare const SETUP_FEE_AGOROT = 39000;
/**
 * Whether set-up and help with a part are on sale (owner, 23 Dec 2026: "the offer is only as an
 * email, not on the site"). Off: no studio can buy them with its plan or later, and the website,
 * terms and plan page don't mention them. Only the private set-up offer email (first
 * SETUP_OFFER_PLACES paying studios, one a week) sells a session. The prices stay, so the code
 * that sells them still works if this is turned on.
 */
export declare const SETUP_FOR_SALE = false;
/**
 * Help with one part (owner, 23 Dec 2026): a 30-minute video session on one part of getting
 * started, for PLATFORM_HELP_PART_AGOROT a part, instead of the full set-up. Paid with the plan
 * payment, or later on the saved card. Each part is bought once; full set-up covers them all.
 */
export declare const PLATFORM_HELP_PART_AGOROT = 14900;
export type HelpPart = 'cards' | 'data' | 'offer';
export declare const HELP_PARTS: readonly HelpPart[];
/** The valid, distinct parts in a fixed order (anything else is dropped). */
export declare function parseHelpParts(value: unknown): HelpPart[];
/**
 * The most a studio ever pays for help in total (owner, 23 Dec 2026): the full set-up price.
 * Parts cost PLATFORM_HELP_PART_AGOROT each until the total would pass this, so the third part
 * costs only what is left (₪149, ₪149, ₪92), and set-up bought after some parts costs only the
 * rest. All three parts include everything the full set-up does.
 */
export declare const HELP_TOTAL_CAP_AGOROT = 39000;
/**
 * What the next help charge is, given what the studio has already paid for help
 * (`paidForHelpAgorot`, real money only: the server reads it with studio_help_paid_agorot).
 * The part price each, never past HELP_TOTAL_CAP_AGOROT in total; ₪1 a part while prices are
 * not live.
 */
export declare function helpPartsChargeAgorot(parts: readonly HelpPart[], opts?: {
    live?: boolean;
    paidForHelpAgorot?: number;
}): number;
/** All three parts: the studio has everything the full set-up includes. */
export declare function helpPartsMakeFullSetup(parts: readonly HelpPart[]): boolean;
/** From two parts on, full set-up is suggested (it costs no more than the rest of the parts). */
export declare function helpPartsSuggestFullSetup(parts: readonly HelpPart[]): boolean;
/**
 * The set-up offer (owner, 23 Dec 2026): the first SETUP_OFFER_PLACES studios whose first real
 * plan payment goes through are emailed an offer of set-up for SETUP_OFFER_PRICE_AGOROT, open
 * for SETUP_OFFER_DAYS. A declined or expired place passes to the next paying studio. Never
 * mentioned on the website, the terms or the payment page. The studio picks what the price buys
 * (owner, 23 Dec 2026): the full set-up, or help with one part.
 */
export declare const SETUP_OFFER_PRICE_AGOROT = 9900;
export declare const SETUP_OFFER_PLACES = 3;
export declare const SETUP_OFFER_DAYS = 7;
/**
 * One session a week (owner, 23 Dec 2026): a new offer goes out only when no other offer is
 * waiting for an answer and none was paid for in the last SETUP_OFFER_GAP_DAYS days.
 */
export declare const SETUP_OFFER_GAP_DAYS = 7;
/**
 * The set-up offer goes out only while this is on. Owner yes 27 Dec 2026 (wording in
 * launch-checklist/setup-offer-email.md): on. Places go only to self-serve studios whose first
 * plan payment at the real price succeeded (assign_setup_offers), earliest first; a ₪1 test
 * payment never takes a place. While off, no place is given and no offer email or refund goes out.
 */
export declare const SETUP_OFFER_EMAILS_ON = true;
/** What a studio that already paid the full set-up fee gets back when it takes an offer place. */
export declare const SETUP_OFFER_REFUND_AGOROT: number;
/** A yearly plan's renewal reminder goes this many days before the payment (platform terms §3). */
export declare const YEARLY_RENEWAL_REMINDER_DAYS = 14;
/** What a studio that already paid for help with a part gets back: one part at the offer price. */
export declare const SETUP_OFFER_PART_REFUND_AGOROT: number;
/** What the offer price buys: the full set-up, or help with one part. */
export type SetupOfferChoice = 'full' | HelpPart;
/** A valid choice, or null. */
export declare function parseSetupOfferChoice(value: unknown): SetupOfferChoice | null;
/** A new self-serve studio's free trial. */
export declare const PLATFORM_TRIAL_DAYS = 14;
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
export declare const PAUSE_STEP_DAYS: {
    readonly newWork: 7;
    readonly admin: 14;
    readonly bookings: 28;
};
export type PauseStep = keyof typeof PAUSE_STEP_DAYS;
export declare const PAUSE_STEPS: readonly PauseStep[];
/** Each step is told this many days before it starts, and again on the day. */
export declare const PAUSE_WARN_DAYS_BEFORE = 3;
/** A caring check-in this many days after a studio stops paying (owner, 31 Dec 2026: "3 days after payment stops"). */
export declare const PAUSE_CHECK_IN_DAYS = 3;
/**
 * After a trial ends without a plan, the studio's pages still take bookings for this long: the
 * last pause step (owner, 31 Dec 2026; it was 5 days from 26 Dec). Every text says the date,
 * never the number of days; trial-grace-one-number.test.ts checks that.
 */
export declare const TRIAL_GRACE_DAYS: 28;
/**
 * False until OpalSwift's billing launches (with the price on the website): until then every
 * charge is the ₪1 test amount, which the Takbull sandbox allows. Flip it in the launch change.
 */
export declare const PLATFORM_PRICES_LIVE = true;
/** The test amount charged while prices are not live (and for a studio with no price set). */
export declare const PLATFORM_TEST_AMOUNT_AGOROT = 100;
/** How many months one payment of the plan pays for. */
/** A real payment (not a ₪1 test): prices are live and it is more than the test amount. */
export declare function isLivePrice(amountAgorot: number, opts?: {
    live?: boolean;
}): boolean;
/**
 * What set-up bought on its own (after the plan payment) charges: the fee less what the studio
 * already paid for help parts, or ₪1 while not live.
 */
export declare function setupChargeAgorot(opts?: {
    live?: boolean;
    paidForHelpAgorot?: number;
}): number;
/** What the set-up offer charges: its price, or ₪1 while prices are not live. */
export declare function setupOfferChargeAgorot(opts?: {
    live?: boolean;
}): number;
export declare function planMonths(interval: PlanInterval): number;
/** Whether the set-up fee is charged: only when the studio ticks it, on either plan. */
export declare function setupCharged(_interval: PlanInterval, withSetup: boolean): boolean;
/** Whether the studio gets the set-up session: when it paid for it. */
export declare function setupIncluded(_interval: PlanInterval, withSetup: boolean): boolean;
/**
 * The plan's own price for one payment (no set-up), in agorot. `overrideAgorot` is a price the
 * platform owner set for one studio; otherwise the plan price, or ₪1 while prices are not live.
 */
/**
 * Whether the OpalSwift plan (plan page, trial banner, trial end) may show on the live site:
 * once prices are live, or for a studio the platform owner switched the plan test on for.
 */
export declare function platformPlanOpen(planTest: boolean, live?: boolean): boolean;
export declare function planPaymentAgorot(interval: PlanInterval, opts?: {
    live?: boolean;
    overrideAgorot?: number | null;
}): number;
/**
 * The first payment: the plan's price plus the set-up fee, or the help parts, when chosen, less
 * what the studio already paid for its set-up call (`setupCallAgorot`, setupCallCreditAgorot).
 */
export declare function firstPaymentAgorot(interval: PlanInterval, withSetup: boolean, opts?: {
    live?: boolean;
    overrideAgorot?: number | null;
    helpParts?: readonly HelpPart[];
    setupCallAgorot?: number | null;
}): number;
/** A first plan payment never goes below this, however much was paid for the set-up call. */
export declare const LEAST_PLAN_PAYMENT_AGOROT = 500;
/**
 * What comes off the first plan payment for a set-up call the studio paid for: all of it, unless
 * the plan costs less (setup_call_credit_for says what was paid and is still kept).
 */
export declare function setupCallCreditAgorot(planAgorot: number, paidAgorot: number | null | undefined): number;
/** "YYYY-MM-DD" plus whole months, kept on the same day of the month (31 Jan + 1 → 28/29 Feb). */
export declare function addMonthsToDay(day: string, months: number): string;
/** "YYYY-MM-DD" plus days. */
export declare function addDaysToDay(day: string, days: number): string;
/** The first day of that day's month: the label of the period a payment is for. */
export declare function monthOfDay(day: string): string;
/**
 * When a plan bought today starts: today, or the day the free trial ends if that is later, so no
 * free day is lost. Days are Israel calendar days ("YYYY-MM-DD").
 */
export declare function planStartDay(today: string, trialEndDay: string | null): string;
/** The next payment after a paid period that started on `startDay`. */
export declare function nextPaymentDay(startDay: string, interval: PlanInterval): string;
/**
 * The next charge after a plan payment: one period after the period it paid for, but never on or
 * before the day it was paid. So a studio that comes back after a pause pays at most one period
 * (the one it owed), and is then billed again one period after that day; the months it was paused
 * are never charged (owner, 31 Dec 2026: "the outstanding bill should not be more than 1 month").
 */
export declare function nextChargeAfterPayment(periodNext: string, paidOn: string, interval: PlanInterval): string;
/** Whole days left in a trial ending at `trialEndsAt` (0 once it has ended). */
export declare function trialDaysLeft(trialEndsAt: string | Date, now?: Date): number;
/**
 * A saved-card plan charge is tried on its due date and these many days later (the 1st, 2nd and
 * 3rd try). After the last one fails, the plan stops (planEndedOn), as a cancelled plan does.
 */
export declare const PLAN_RETRY_DAYS: readonly number[];
/** The day of the last try for a payment due on `dueDay`. */
export declare function lastPlanTryDay(dueDay: string): string;
/** The day of try number `failedSoFar + 1` for a payment due on `dueDay`, or null after the last. */
export declare function nextPlanTryDay(dueDay: string, failedSoFar: number): string | null;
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
/**
 * The last day of a plan that stopped ("YYYY-MM-DD"), once that day is over; null while the plan
 * runs. One rule for every studio that isn't paying (owner, 31 Dec 2026):
 * - cancelled: the day the plan page promised ("Your plan runs until 31 January");
 * - unpaid: every try to charge it failed; the day of the last try (PLAN_RETRY_DAYS).
 * Never before free time OpalSwift gave the studio is over. A saved card is not a plan: it stays
 * saved after a plan ends. private.studio_plan_ended_on in the database is the same rule;
 * plan-ended-one-rule.test.ts and the database test hold them together.
 */
export declare function planEndedOn(s: PlanEndFacts, now?: Date): string | null;
/** Why the plan would stop (whether or not that day has come): cancelled wins over unpaid. */
export declare function planEndReason(s: PlanEndFacts): PlanEndReason | null;
/** After a plan ends, client pages take bookings through this day (TRIAL_GRACE_DAYS, as after a trial). */
export declare function lastBookingDayAfterPlan(endedOn: string): string;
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
export declare function stoppedPayingAt(s: {
    trialEndsAt: string | null;
    planEndedOn?: string | null;
}): number | null;
/** When each pause step starts (ISO), for a studio that stopped paying at `stoppedAt` (ms). */
export declare function pauseStepStarts(stoppedAt: number): Record<PauseStep, string>;
export declare function trialAccess(s: {
    trialEndsAt: string | null;
    bookingsCloseAt?: string | null;
    hasPlan: boolean;
    planEndedOn?: string | null;
}, now?: Date): TrialAccess;
/** No new clients, classes, projects, imports or group emails (the first pause step and later). */
export declare function newWorkPaused(access: TrialAccess): boolean;
/** When new bookings pause for a trial that ends at `trialEndsAt` with no plan. */
export declare function bookingsCloseAfterTrial(trialEndsAt: string): string;
/** "3 more months": how much free time the platform owner's button gives a studio. */
export declare const FREE_UNTIL_MONTHS = 3;
/**
 * The day "3 more months" fills in (yyyy-mm-dd): from today for a studio on its ordinary trial, or
 * from its last free day for one that already has longer.
 */
export declare function moreFreeUntil(today: string, freeUntil: string): string;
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
export declare const JOINING_PRICES: readonly JoiningPriceStep[];
/** First 3 monthly payments at the launch price, then the normal monthly price. */
export declare const JOINING_PRICE_MONTHS = 3;
/** Founding annual, year 1, for trials started by FOUNDING_ANNUAL_LAST_DAY. Renews at PLAN_PRICE_AGOROT.year. */
export declare const FOUNDING_ANNUAL_AGOROT = 178800;
/** Last Israel day a trial may start and still take founding annual (same window as the monthly launch offer). */
export declare const FOUNDING_ANNUAL_LAST_DAY = "2027-01-31";
/** Founding annual shown as a monthly equivalent (never charged on its own). */
export declare const FOUNDING_ANNUAL_PER_MONTH_AGOROT: number;
/** The email that the joining price ends goes this many days before (same as the yearly reminder). */
export declare const JOINING_PRICE_REMINDER_DAYS = 14;
/** The joining price on an Israel day (yyyy-mm-dd), or null once the last one has ended. */
export declare function joiningPriceOn(day: string, steps?: readonly JoiningPriceStep[]): JoiningPriceStep | null;
/** The day after a step's last day: when the price goes up. */
export declare function joiningPriceRisesOn(step: JoiningPriceStep): string;
/**
 * The Israel day that sets a studio's joining price: the day its free trial started, for its first
 * plan; the day it pays, for a studio coming back after a plan it had before. A studio given more
 * free time (platform_set_free_until) goes by the trial end it signed up with.
 */
export declare function joiningPriceDay(s: {
    today: string;
    trialEndsAt: string | null;
    signupTrialEndsAt?: string | null;
    hadPlanBefore: boolean;
}): string;
/**
 * The first normal payment after a launch offer: JOINING_PRICE_MONTHS on for monthly, 12 months
 * on for founding annual.
 */
export declare function joiningPriceEndsOn(firstPeriodStart: string, interval?: PlanInterval): string;
/**
 * The first-payment override for a studio on the launch offer or with a founder place: its monthly
 * price, or its first year at once for a yearly plan. Null when the studio is not on the offer.
 */
export declare function launchOfferOverrideAgorot(interval: PlanInterval, joining: JoiningPriceStep | null): number | null;
/** The first year at once on this price: a founder place's own, or founding annual. */
export declare function launchYearAgorot(joining: JoiningPriceStep): number;
/**
 * What a studio's saved plan charges on `chargeDay`: the interval and the price set for that
 * studio. A launch offer runs until `joiningPriceUntil` (monthly launch or founding annual);
 * from that day the normal price (`joiningEnded` asks the caller to clear it on the subscription).
 */
export declare function savedPlanCharge(sub: {
    billingInterval: PlanInterval | null;
    pendingInterval?: PlanInterval | null;
    monthlyAmountAgorot: number | null;
    joiningPriceUntil?: string | null;
}, chargeDay: string): {
    interval: PlanInterval;
    overrideAgorot: number | null;
    joiningEnded: boolean;
};
/**
 * The joining price a studio pays if it chooses a plan today, or null (prices not live yet, a
 * price the platform owner set for this studio, or no joining price left). The plan page and the
 * "Pay" handler both use this, so they always show and charge the same amount.
 */
export declare function studioJoiningPrice(s: {
    today: string;
    trialEndsAt: string | null;
    signupTrialEndsAt?: string | null;
    hadPlanBefore: boolean;
    monthlyAmountAgorot: number | null;
    joiningPriceUntil: string | null;
    /** The monthly price of the founder place this studio holds (PrivateOffer). */
    privateMonthlyAgorot?: number | null;
}, opts?: {
    live?: boolean;
    steps?: readonly JoiningPriceStep[];
}): JoiningPriceStep | null;
/** A launch offer still running on `today` (yyyy-mm-dd). */
export declare function joiningPriceRuns(joiningPriceUntil: string | null | undefined, today: string): boolean;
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
export declare function founderYearAgorot(monthlyAgorot: number): number;
/** The sign-up link's parameter that carries a private code: /create-studio?offer=CODE. */
export declare const PRIVATE_OFFER_PARAM = "offer";
/** Platform → Billing ?founder_email=: Founder places opens with this address filled in (HQ's new-studio alert). */
export declare const FOUNDER_EMAIL_PARAM = "founder_email";
/** The code kept on a new sign-up's account, for an email link opened on another device. */
export declare const PRIVATE_OFFER_METADATA_KEY = "private_offer_code";
/** A typed or linked code in the form it is stored in, or null when it can't be one. */
export declare function parsePrivateCode(value: unknown): string | null;
/** A new founder code starts with this (newBookingCode in bookingLink.ts). */
export declare const FOUNDER_CODE_PREFIX = "FOUNDER";
/** How long a founder code can be used for, unless the owner picks another last day. */
export declare const FOUNDER_CODE_DAYS = 14;
/** Days before a founder price ends that the platform owner is asked to choose the next price. */
export declare const FOUNDER_OWNER_REMINDER_DAYS = 30;
/**
 * The soft step used when the owner hasn't chosen by the time the founder must be told, and the
 * Founders page has no step saved: the public launch monthly price, for JOINING_PRICE_MONTHS.
 */
export declare const FOUNDER_SOFT_STEP_DEFAULT: {
    readonly agorot: number;
    readonly months: 3;
};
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
export declare function founderNextPrice(p: FounderNextPrice): FounderNextPrice;
/** The soft step: the owner's saved step, else FOUNDER_SOFT_STEP_DEFAULT; then the normal price. */
export declare function founderSoftStep(saved: {
    step_agorot: number | null;
    step_months: number | null;
} | null): FounderNextPrice;
/** Once a founder was told a next price, a new one is allowed only if it is lower (or the same for longer). */
export declare function founderPriceChangeAllowed(told: FounderNextPrice | null, next: FounderNextPrice): boolean;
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
export declare function founderPriceAtCharge(s: FounderPriceState, chargeDay: string): {
    overrideAgorot: number | null;
    joiningPriceUntil: string | null;
    monthlyAmountAgorot: number | null;
    founderPriceAsk: boolean;
    clearNext: boolean;
} | null;
/**
 * The step a monthly founder sees before paying (owner, 29 Dec 2026: "real price needs to be
 * transparent"): their price, then this for its months, then the normal price.
 */
export declare function founderShownStep(offer: {
    step_agorot?: number | null;
    step_months?: number | null;
} | null): FounderNextPrice;
//# sourceMappingURL=platformPlan.d.ts.map