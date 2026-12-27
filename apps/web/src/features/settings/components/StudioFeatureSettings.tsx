import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { supabase } from '@/lib/supabase';
import { EarlyFeaturesSetting } from '@/features/whats-new/EarlyFeaturesSetting';
import { AskAboutStudioSetting } from '@/features/assistant/AskAboutStudioSetting';

import { queryKeys } from '@/lib/queryKeys';
import { FEATURES, type FeatureKey } from '@shared/index';
export interface StudioFeature {
  feature_key: string;
  description: string;
  feature_set: string;
  is_on: boolean;
}

/** "billing:dunning.enabled" → "billing_dunning_enabled" (i18n keys can't hold ":" or "."). */
export function featureLabelKey(featureKey: string): string {
  return `settings.features.keys.${featureKey.replace(/[^a-zA-Z0-9]/g, '_')}`;
}

/** The one-line "what it does" under each switch. */
export function featureWhatKey(featureKey: string): string {
  return `settings.features.what.${featureKey.replace(/[^a-zA-Z0-9]/g, '_')}`;
}

/**
 * The only switches a studio sees, in the order shown (owner, 23 Dec 2026: less is more, say
 * plainly what each one does). A key is listed here only when switching it off really hides
 * something in the app today. Every other key the studio has (monthly fees, extras that are
 * only a name in the registry, and so on) is never shown: a switch that does nothing is clutter.
 * Add a key here, with its EN and HE label and "what" line, once the app gates something on it.
 */
export const STUDIO_SWITCHES: readonly { key: FeatureKey; set: 'booking' | 'classes' | 'projects' }[] = [
  { key: FEATURES.scheduling.clientBooking, set: 'booking' },
  { key: FEATURES.scheduling.adminBooking, set: 'booking' },
  { key: FEATURES.scheduling.googleCalendar, set: 'booking' },
  { key: FEATURES.scheduling.penalties, set: 'booking' },
  { key: FEATURES.offerings.structure, set: 'classes' },
  { key: FEATURES.scheduling.calendarView, set: 'classes' },
  { key: FEATURES.billing.quotes, set: 'projects' },
];

/** Pure: the studio's switches grouped by set, in the order above. Keys not listed are left out. */
export function groupStudioFeatures(features: StudioFeature[]): [string, StudioFeature[]][] {
  const groups: [string, StudioFeature[]][] = [];
  for (const { key, set } of STUDIO_SWITCHES) {
    const feature = features.find((f) => f.feature_key === key);
    if (!feature) continue;
    const group = groups.find(([s]) => s === set);
    if (group) group[1].push(feature);
    else groups.push([set, [feature]]);
  }
  return groups;
}

export const STUDIO_FEATURES_QUERY = 'studio-features';

/**
 * Settings: "Features". The parts of the app a studio can switch off to keep its menus simple,
 * each with one plain line on what it does. Everything is included, so a switch never changes
 * the price. Switching off only hides it, and nothing is deleted. Features the studio doesn't
 * have aren't listed (OpalSwift sets those); "Your business" decides the big areas.
 */
export function StudioFeatureSettings() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const queryClient = useQueryClient();

  const features = useQuery({
    queryKey: [STUDIO_FEATURES_QUERY, tenant?.id],
    enabled: Boolean(tenant?.id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('studio_feature_states', { p_tenant_id: tenant!.id });
      if (error) throw error;
      return (data ?? []) as StudioFeature[];
    },
  });

  const toggle = useMutation({
    mutationFn: async ({ featureKey, on }: { featureKey: string; on: boolean }) => {
      const { error } = await supabase.rpc('set_feature_optout', {
        p_tenant_id: tenant!.id,
        p_feature_key: featureKey,
        p_off: !on,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [STUDIO_FEATURES_QUERY, tenant?.id] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.featureGate(tenant?.id) });
    },
  });

  if (!tenant) return null;
  const groups = groupStudioFeatures(features.data ?? []);

  return (
    <section className="space-y-6" aria-labelledby={`${id}-title`}>
      <header className="space-y-1">
        <h2 id={`${id}-title`} className="text-lg font-semibold text-foreground">
          {t('settings.features.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('settings.features.intro')}</p>
      </header>

      <EarlyFeaturesSetting />
      <AskAboutStudioSetting />

      {features.isLoading && <p role="status">{t('common.loading')}</p>}
      {features.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t('settings.features.load_failed')}
        </p>
      )}
      {toggle.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t('settings.features.save_failed')}
        </p>
      )}
      {features.data && groups.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('settings.features.none')}</p>
      )}

      {groups.map(([set, items]) => (
        <fieldset key={set} className="space-y-2">
          <legend className="text-sm font-medium">{t(`settings.features.sets.${set}`, { defaultValue: set })}</legend>
          <ul className="space-y-2">
            {items.map((feature) => {
              const inputId = `${id}-${feature.feature_key.replace(/[^a-zA-Z0-9]/g, '-')}`;
              return (
                <li key={feature.feature_key} className="flex items-start gap-2 text-sm">
                  <input
                    className="mt-1"
                    aria-describedby={`${inputId}-what`}
                    id={inputId}
                    type="checkbox"
                    role="switch"
                    checked={feature.is_on}
                    disabled={toggle.isPending}
                    onChange={(e) => toggle.mutate({ featureKey: feature.feature_key, on: e.target.checked })}
                  />
                  <div>
                    <label htmlFor={inputId} className="font-medium">
                      {t(featureLabelKey(feature.feature_key), { defaultValue: feature.description })}
                    </label>
                    <p id={`${inputId}-what`} className="text-muted-foreground">
                      {t(featureWhatKey(feature.feature_key))}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </fieldset>
      ))}
    </section>
  );
}
