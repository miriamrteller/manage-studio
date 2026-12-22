import { supabase } from '@/lib/supabase';
import { HEALTH_FUND_APPS, healthFundRates, isHealthFundApp, type HealthFundApp } from '@shared/healthFundApps';

export interface HealthFundSettings {
  enabled: boolean;
  apps: HealthFundApp[];
  /** What each app pays the studio per visit, in minor units (optional). */
  rates: Partial<Record<HealthFundApp, number>>;
}

export const HEALTH_FUND_KEY = ['health-fund'];

/** The studio's switch (off when there is no row yet), its apps and rates. */
export async function fetchHealthFundSettings(tenantId: string): Promise<HealthFundSettings> {
  const { data, error } = await supabase
    .from('tenant_health_fund_settings')
    .select('enabled, apps, rates_minor')
    .eq('tenant_id', tenantId)
    .maybeSingle();
  if (error) throw error;
  return {
    enabled: data?.enabled === true,
    apps: (data?.apps ?? []).filter(isHealthFundApp),
    rates: healthFundRates(data?.rates_minor),
  };
}

export async function saveHealthFundSettings(tenantId: string, values: HealthFundSettings) {
  const apps = HEALTH_FUND_APPS.filter((a) => values.apps.includes(a));
  const rates: Record<string, number> = {};
  for (const app of apps) {
    const rate = values.rates[app];
    if (rate) rates[app] = rate;
  }
  const { error } = await supabase
    .from('tenant_health_fund_settings')
    .upsert({ tenant_id: tenantId, enabled: values.enabled, apps, rates_minor: rates }, { onConflict: 'tenant_id' });
  if (error) throw error;
}

/** The "Sports or fitness" answer in Settings > Your business. */
export async function fetchSportsFitness(tenantId: string): Promise<boolean> {
  const { data, error } = await supabase.from('tenants').select('sports_fitness').eq('id', tenantId).maybeSingle();
  if (error) throw error;
  return data?.sports_fitness === true;
}

export interface HealthFundVisit {
  id: string;
  app: HealthFundApp;
  visitor_name: string;
  paid: boolean;
}

export async function fetchHealthFundVisits(offeringId: string, date: string): Promise<HealthFundVisit[]> {
  const { data, error } = await supabase.rpc('get_health_fund_visits', {
    p_offering_id: offeringId,
    p_session_date: date,
  });
  if (error) throw error;
  return ((data ?? []) as unknown as HealthFundVisit[]).filter((v) => isHealthFundApp(v.app));
}

export async function addHealthFundVisit(offeringId: string, date: string, app: HealthFundApp, name: string) {
  const { error } = await supabase.rpc('add_health_fund_visit', {
    p_offering_id: offeringId,
    p_session_date: date,
    p_app: app,
    p_visitor_name: name.trim(),
  });
  if (error) throw error;
}

export async function removeHealthFundVisit(visitId: string) {
  const { error } = await supabase.rpc('remove_health_fund_visit', { p_visit_id: visitId });
  if (error) throw error;
}

/** Every visit the apps have not paid for yet (studio admins only). */
export async function fetchUnpaidHealthFundVisits(tenantId: string): Promise<{ app: string }[]> {
  const { data, error } = await supabase
    .from('health_fund_visits')
    .select('app')
    .eq('tenant_id', tenantId)
    .is('paid_at', null);
  if (error) throw error;
  return data ?? [];
}

export async function markHealthFundPaid(app: HealthFundApp): Promise<number> {
  const { data, error } = await supabase.rpc('mark_health_fund_paid', { p_app: app });
  if (error) throw error;
  return data ?? 0;
}
