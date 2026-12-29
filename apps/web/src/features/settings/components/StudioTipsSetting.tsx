import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Switch } from '@/components/ui/switch';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { supabase } from '@/lib/supabase';

/**
 * Settings > Features: "Tips from OpalSwift by email" (owner, 29 Dec 2026). On by default; the
 * "Stop tips like this" link in each email switches this off too.
 */
export function StudioTipsSetting() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const qc = useQueryClient();
  const queryKey = queryKeys.studioTips(tenant?.id);
  const tips = useQuery({
    queryKey,
    enabled: Boolean(tenant?.id),
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase.from('tenants').select('studio_tips').eq('id', tenant!.id).single();
      if (error) throw error;
      return data.studio_tips;
    },
  });
  const save = useMutation({
    mutationFn: async (on: boolean) => {
      const { error } = await supabase.rpc('set_studio_tips', { p_tenant_id: tenant!.id, p_on: on });
      if (error) throw error;
      return on;
    },
    onSuccess: (on) => qc.setQueryData(queryKey, on),
  });

  if (!tenant) return null;
  return (
    <section className="space-y-2 rounded-lg border border-gray-200 p-4" aria-labelledby={`${id}-label`}>
      <div className="flex items-center justify-between gap-4">
        <label id={`${id}-label`} htmlFor={`${id}-switch`} className="font-semibold">
          {t('settings.features.studio_tips_label')}
        </label>
        <Switch
          id={`${id}-switch`}
          checked={save.isPending ? save.variables : tips.data ?? true}
          disabled={!tips.isSuccess || save.isPending}
          onCheckedChange={(on) => save.mutate(on)}
          aria-describedby={`${id}-help`}
        />
      </div>
      <p id={`${id}-help`} className="text-sm text-muted-foreground">{t('settings.features.studio_tips_what')}</p>
      {tips.isError && <p role="alert" className="text-sm text-destructive">{t('settings.features.load_failed')}</p>}
      {save.isError && <p role="alert" className="text-sm text-destructive">{t('settings.features.save_failed')}</p>}
    </section>
  );
}
