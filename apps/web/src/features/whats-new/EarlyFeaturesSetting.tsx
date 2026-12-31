import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Switch } from '@/components/ui/switch';
import { useTenant } from '@/hooks/useTenant';
import { supabase } from '@/lib/supabase';
import { EARLY_FEATURES_QUERY, useEarlyFeatures } from './useEarlyFeatures';

/**
 * Settings > Features, at the top: "Get new features early" (owner, 16 Dec 2026).
 * Off (default): new features arrive together on the 1st of each month. On: the day they're
 * ready. Fixes always arrive straight away either way.
 */
export function EarlyFeaturesSetting() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const queryClient = useQueryClient();
  const { switchOn, isLoading } = useEarlyFeatures();

  const save = useMutation({
    mutationFn: async (on: boolean) => {
      const { error } = await supabase.rpc('set_tenant_early_features', { p_tenant_id: tenant!.id, p_on: on });
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: [EARLY_FEATURES_QUERY, tenant?.id] }),
  });

  if (!tenant) return null;
  const checked = save.isPending && save.variables !== undefined ? save.variables : switchOn;

  return (
    <section className="space-y-2 rounded-lg border border-gray-200 p-4" aria-labelledby={`${id}-label`}>
      <div className="flex items-center justify-between gap-4">
        <label id={`${id}-label`} htmlFor={`${id}-switch`} className="font-semibold">
          {t('whats_new.setting.label')}
        </label>
        <Switch
          id={`${id}-switch`}
          checked={checked}
          disabled={isLoading || save.isPending}
          onCheckedChange={(on) => save.mutate(on)}
          aria-describedby={`${id}-help`}
        />
      </div>
      <div id={`${id}-help`} className="space-y-1 text-sm text-muted-foreground">
        <p>{t('whats_new.setting.off')}</p>
        <p>{t('whats_new.setting.on')}</p>
        <p>{t('whats_new.setting.fixes')}</p>
      </div>
      {save.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t('settings.features.save_failed')}
        </p>
      )}
    </section>
  );
}
