import { useTranslation } from 'react-i18next';
import { useTenant } from '@/hooks/useTenant';
import { useLiveSkins } from '@/features/skins/useSkins';
import { wizardFieldOptions } from '@/features/skins/wizardFields';

/**
 * Settings → Business, "Your field": shown, not changed (owner, 23 Dec 2026: changing it would
 * make all the back data wrong; a different kind of business opens another account). It is
 * chosen once in the set-up wizard; the tenants_field_fixed trigger refuses a change from the
 * app, and support corrects a genuine mistake through a reviewed prod task. One sign-in account
 * holds one studio (create_self_serve_studio refuses a second), so another account needs
 * another email address.
 */
export function BusinessFieldSetting() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const { data: liveSkins } = useLiveSkins();
  const skin = tenant?.skin ?? null;
  if (!skin) return null;
  const name =
    wizardFieldOptions(liveSkins, i18n.language).find((o) => o.id === skin)?.name ??
    t(`studio_setup.vertical_${skin}`, { defaultValue: skin });

  return (
    <div className="space-y-1 min-w-0">
      <p className="text-sm font-medium">{t('settings.business.field_legend')}</p>
      <p className="break-words">{name}</p>
      <p className="text-xs text-muted-foreground">{t('settings.business.field_fixed')}</p>
    </div>
  );
}
