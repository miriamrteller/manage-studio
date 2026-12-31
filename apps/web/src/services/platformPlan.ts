import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import type { HelpPart, PlanInterval, PrivateOffer, SetupOfferChoice } from '@shared/platformPlan';
import { deletionDayZero, deletionSchedule, type DeletionReason, RESTORE_HOURS } from '@shared/studioDeletion';

/**
 * The studio's own OpalSwift plan (what it pays OpalSwift): screens read it and act on it
 * through here rather than calling the database themselves.
 */
export type MyStudioSubscription = {
  sub_status: string | null;
  trial_ends_at: string | null;
  /** The trial end it signed up with, when the platform owner gave it a later one. */
  signup_trial_ends_at?: string | null;
  card_last4: string | null;
  card_expiry: string | null;
  next_charge_on: string | null;
  failed_attempts?: number | null;
  last_payment_status: string | null;
  last_payment_agorot: number | null;
  billing_interval: PlanInterval | null;
  setup_included: boolean | null;
  cancel_at_period_end: boolean | null;
  paid_through: string | null;
  monthly_amount_agorot: number | null;
  has_subscription: boolean | null;
  pending_interval?: PlanInterval | null;
  help_parts?: string[] | null;
  /** What the studio has paid for help so far (the ₪390 limit). */
  help_paid_agorot?: number | null;
  /** The joining price runs until this day (monthly only), then the normal price. */
  joining_price_until?: string | null;
  /** The studio paid a real plan before (a studio that comes back gets the price of that day). */
  had_plan_before?: boolean | null;
  /** Free time OpalSwift gave the studio: no plan ends before it is over. */
  founder?: boolean | null;
  free_until?: string | null;
};

/** The signed-in admin's studio plan, or null. */
export async function fetchMyStudioSubscription(): Promise<MyStudioSubscription | null> {
  const { data, error } = await supabase.rpc('my_studio_subscription');
  if (error) throw error;
  return ((data as MyStudioSubscription[] | null) ?? [])[0] ?? null;
}

/** When this studio would be closed and deleted (owner, 31 Dec 2026); null while held or paying. */
export interface MyStudioDeletion {
  stopped_at: string | null;
  reason: DeletionReason | null;
  paid_before: boolean;
  needs_notice: boolean;
  notice_sent_at: string | null;
  closed_at: string | null;
  closing_email_at: string | null;
}

export async function fetchMyStudioDeletion(): Promise<MyStudioDeletion | null> {
  const { data, error } = await supabase.rpc('my_studio_deletion');
  if (error) throw error;
  return (data as MyStudioDeletion | null) ?? null;
}

/** The day this studio closes, or, once closed, the last moment paying opens it again (ISO); null when none. */
export function studioDeletionDay(d: MyStudioDeletion | null): { closed: boolean; at: string } | null {
  if (!d?.stopped_at || !d.reason) return null;
  if (d.closed_at) {
    return d.closing_email_at ? { closed: true, at: new Date(Date.parse(d.closing_email_at) + RESTORE_HOURS * 3_600_000).toISOString() } : null;
  }
  const day0 = deletionDayZero(Date.parse(d.stopped_at), d.notice_sent_at, d.needs_notice);
  return day0 === null ? null : { closed: false, at: deletionSchedule(day0, d.reason, d.paid_before).closesAt };
}

/** What this studio paid for its set-up call, still to come off its first plan payment (agorot). */
export async function fetchMySetupCallCredit(): Promise<number> {
  const { data, error } = await supabase.rpc('my_setup_call_credit');
  if (error) throw error;
  return Number(data) || 0;
}

/** The founder place this studio holds for its first plan, or null. */
export async function fetchMyPrivateOffer(): Promise<PrivateOffer | null> {
  const { data, error } = await supabase.rpc('my_private_offer');
  if (error) throw error;
  return ((data as PrivateOffer[] | null) ?? [])[0] ?? null;
}

export type PrivateCodeAnswer = 'ok' | 'unknown_code' | 'ended' | 'not_new';

/** "I have a code": uses it for this studio. */
export async function claimPrivateOffer(code: string): Promise<PrivateCodeAnswer> {
  const { data, error } = await supabase.rpc('claim_private_offer', { p_code: code });
  if (error) throw error;
  return data as PrivateCodeAnswer;
}

/** Sign-up page: what a code gives, or null when it is unknown or has ended. */
export async function fetchPrivateOfferByCode(code: string): Promise<PrivateOffer | null> {
  const { data, error } = await supabase.rpc('private_offer_by_code', { p_code: code });
  if (error) throw error;
  return ((data as PrivateOffer[] | null) ?? [])[0] ?? null;
}

/** Opens a payment for the chosen plan: the edge function's answer body and any invoke error. */
export async function startPlanPayment(choice: { interval: PlanInterval; withSetup: boolean; helpParts?: HelpPart[] }) {
  const { data, error } = await supabase.functions.invoke('platform-billing-card', {
    body: { interval: choice.interval, with_setup: choice.withSetup, help_parts: choice.helpParts ?? [] },
  });
  const body = await parseFunctionInvokeBody(data, error);
  return { body, error };
}

/** Cancel plan (true) or Keep my plan (false). */
export async function setPlanCancelled(cancel: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_my_plan_cancelled', { p_cancel: cancel });
  if (error) throw error;
}

/** Switch to yearly (or keep monthly): takes effect at the next payment. */
export async function setPlanInterval(interval: PlanInterval): Promise<void> {
  const { error } = await supabase.rpc('set_my_plan_interval', { p_interval: interval });
  if (error) throw error;
}

/** Change card: opens a ₪1 check for the new card, refunded straight away. */
export async function startCardChange() {
  const { data, error } = await supabase.functions.invoke('platform-billing-card', { body: { action: 'change_card' } });
  const body = await parseFunctionInvokeBody(data, error);
  return { body, error };
}

/** Add set-up later: charges the set-up fee on the saved card. */
export async function buySetupLater() {
  const { data, error } = await supabase.functions.invoke('platform-billing-card', { body: { action: 'buy_setup' } });
  const body = await parseFunctionInvokeBody(data, error);
  return { body, error };
}

/** Add help parts later: charges the part price for each on the saved card. */
export async function buyHelpPartsLater(parts: HelpPart[]) {
  const { data, error } = await supabase.functions.invoke('platform-billing-card', { body: { action: 'buy_help', help_parts: parts } });
  const body = await parseFunctionInvokeBody(data, error);
  return { body, error };
}

/** The studio's set-up offer (first paying studios only), or null. */
export type MySetupOffer = {
  kind: 'offer' | 'refund';
  status: 'open' | 'accepted' | 'paid' | 'declined' | 'expired';
  price_agorot: number;
  expires_at: string | null;
  charge_status: 'none' | 'pending' | 'succeeded' | 'failed';
  refund_agorot: number | null;
  card_last4: string | null;
  /** The part the offer paid for; null is the full set-up. */
  chosen_part: HelpPart | null;
  /** Parts the studio already has (they can't be picked again). */
  help_parts: HelpPart[];
};

export async function fetchMySetupOffer(): Promise<MySetupOffer | null> {
  const { data, error } = await supabase.rpc('my_setup_offer');
  if (error) throw error;
  return ((data as MySetupOffer[] | null) ?? [])[0] ?? null;
}

/** Accept, No thanks (with the optional "Did you manage on your own?") or Pay (for the chosen option). */
export async function answerSetupOffer(
  answer: 'accept' | 'decline' | 'pay',
  opts: { managedAlone?: boolean; choice?: SetupOfferChoice } = {},
) {
  const { data, error } = await supabase.functions.invoke('platform-billing-card', {
    body: {
      action: 'setup_offer',
      answer,
      ...(opts.managedAlone === undefined ? {} : { managed_alone: opts.managedAlone }),
      ...(opts.choice ? { choice: opts.choice } : {}),
    },
  });
  const body = await parseFunctionInvokeBody(data, error);
  return { body, error };
}

/** The private link to a studio's files (_shared/studio-files-link.ts): email a code, or get the download. */
export async function askStudioFiles(files: 'code' | 'get', body: { token: string; code?: string }) {
  return supabase.functions.invoke(`run-platform-billing?files=${files}`, { body });
}
