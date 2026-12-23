import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import type { PlanInterval } from '@shared/platformPlan';

/**
 * The studio's own OpalSwift plan (what it pays OpalSwift): screens read it and act on it
 * through here rather than calling the database themselves.
 */
export type MyStudioSubscription = {
  sub_status: string | null;
  trial_ends_at: string | null;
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
};

/** The signed-in admin's studio plan, or null. */
export async function fetchMyStudioSubscription(): Promise<MyStudioSubscription | null> {
  const { data, error } = await supabase.rpc('my_studio_subscription');
  if (error) throw error;
  return ((data as MyStudioSubscription[] | null) ?? [])[0] ?? null;
}

/** Opens a payment for the chosen plan: the edge function's answer body and any invoke error. */
export async function startPlanPayment(choice: { interval: PlanInterval; withSetup: boolean }) {
  const { data, error } = await supabase.functions.invoke('platform-billing-card', {
    body: { interval: choice.interval, with_setup: choice.interval === 'month' && choice.withSetup },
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
