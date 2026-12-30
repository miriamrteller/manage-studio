import { supabase } from '@/lib/supabase';

/**
 * A founder's next price (Platform → Billing → Founders, owner 29 Dec 2026). The rules (cap,
 * soft step, only lower once told) are in @shared/platformPlan; the database checks "only lower".
 */
export type FounderPriceRow = {
  tenant_id: string;
  studio: string;
  monthly_agorot: number | null;
  ends_on: string;
  next_agorot: number | null;
  next_months: number | null;
  next_ask: boolean;
  chosen: boolean;
  told: boolean;
  /** The step shown before the founder paid: the owner can't choose more than it. */
  shown_agorot: number | null;
  shown_months: number | null;
};

export type FounderStep = { step_agorot: number | null; step_months: number | null };

export async function fetchFounderPrices(): Promise<FounderPriceRow[]> {
  const { data, error } = await supabase.rpc('platform_founder_prices');
  if (error) throw error;
  return (data as FounderPriceRow[] | null) ?? [];
}

export async function fetchFounderStep(): Promise<FounderStep | null> {
  const { data, error } = await supabase.rpc('platform_founder_step');
  if (error) throw error;
  return ((data as FounderStep[] | null) ?? [])[0] ?? null;
}

export async function saveFounderStep(step: { agorot: number; months: number }): Promise<void> {
  const { error } = await supabase.rpc('save_platform_founder_step', { p_step_agorot: step.agorot, p_step_months: step.months });
  if (error) throw error;
}

/** 'ok', or why not: 'only_lower' (the founder was already told a price), 'invalid', 'not_founder'. */
export async function setFounderNextPrice(
  tenantId: string,
  next: { agorot: number | null; months: number | null; ask: boolean },
): Promise<string> {
  const { data, error } = await supabase.rpc('set_founder_next_price', {
    p_tenant_id: tenantId,
    // NULL is "the normal price"; the generated types can't say so.
    p_agorot: next.agorot as number,
    p_months: next.months as number,
    p_ask: next.ask,
  });
  if (error) throw error;
  return String(data);
}
