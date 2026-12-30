import { supabase } from '../../../lib/supabase';
import type { FeatureState, TenantOption } from '../types/feature-admin';

export async function fetchTenants(): Promise<TenantOption[]> {
  const { data, error } = await supabase.from('tenants').select('id, name, subdomain, plan, payment_flow, teaches_classes, family_accounts, client_booking').order('name');
  if (error) throw new Error(`Failed to fetch studios: ${error.message}`);
  return (data ?? []) as TenantOption[];
}

/** Every feature for one studio: its set, default and the owner's override (operator only). */
export async function fetchFeatureStates(tenantId: string): Promise<FeatureState[]> {
  const { data, error } = await supabase.rpc('platform_tenant_feature_states', { p_tenant_id: tenantId });
  if (error) throw new Error(`Failed to fetch features: ${error.message}`);
  return (data ?? []) as FeatureState[];
}

/** enabled: true = grant, false = remove, null = back to the default. Audited in the database. */
export async function setFeatureOverride(
  tenantId: string,
  featureKey: string,
  enabled: boolean | null,
): Promise<void> {
  const { error } = await supabase.rpc('platform_set_feature_override', {
    p_tenant_id: tenantId,
    p_feature_key: featureKey,
    // NULL clears the override; generated types cannot express a nullable argument.
    p_enabled: enabled as boolean,
  });
  if (error) throw new Error(`Failed to change feature: ${error.message}`);
}

/**
 * Pure: the override to store when the owner flips a feature to `next`. Flipping back to what
 * the studio gets by default clears the override, so later plan or profile changes apply again.
 */
export function overrideFor(state: Pick<FeatureState, 'default_on'>, next: boolean): boolean | null {
  return next === state.default_on ? null : next;
}

/** A "Your business" answer for one studio, set by the owner. Same audited setter the studio uses. */
export async function setStudioProfile(tenantId: string, patch: Record<string, string | boolean>): Promise<void> {
  const { error } = await supabase.rpc('set_business_profile', { p_tenant_id: tenantId, ...patch });
  if (error) throw new Error(`Failed to change feature: ${error.message}`);
}

/** What "Free until" needs about one studio (platform_billing_overview, platform owner only). */
export interface StudioFreeTime {
  tenant_id: string;
  trial_ends_at: string | null;
  card_last4: string | null;
}

export async function fetchStudioFreeTime(tenantId: string): Promise<StudioFreeTime | null> {
  const { data, error } = await supabase.rpc('platform_billing_overview');
  if (error) throw new Error(`Failed to fetch the studio's free time: ${error.message}`);
  return ((data ?? []) as StudioFreeTime[]).find((s) => s.tenant_id === tenantId) ?? null;
}

/** Free to the end of `day` (yyyy-mm-dd, Israel). The database refuses a day that can't be used. */
export async function setFreeUntil(tenantId: string, day: string): Promise<void> {
  const { error } = await supabase.rpc('platform_set_free_until', { p_tenant_id: tenantId, p_day: day });
  if (error) throw new Error(error.message);
}
