import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch } from '@/components/ui/switch';
import { useAskAboutStudio } from './askAboutStudio';

/**
 * Settings > Features: "Ask about your studio's records" (owner yes, 24 Dec 2026). Shown only
 * where Ask OpalSwift is on (every studio since 31 Dec 2026). Off by default; the same switch as the card in the Ask OpalSwift panel.
 */
export function AskAboutStudioSetting() {
  const { t } = useTranslation();
  const id = useId();
  const studio = useAskAboutStudio();
  if (!studio.available) return null;

  return (
    <section
      data-tour="ask-about-studio"
      className="space-y-2 rounded-lg border border-gray-200 p-4"
      aria-labelledby={`${id}-label`}
    >
      <div className="flex items-center justify-between gap-4">
        <label id={`${id}-label`} htmlFor={`${id}-switch`} className="font-semibold">
          {t('assistant.studio.setting_label')}
        </label>
        <Switch
          id={`${id}-switch`}
          checked={studio.on}
          disabled={studio.isLoading || studio.save.isPending}
          onCheckedChange={(on) => studio.save.mutate(on)}
          aria-describedby={`${id}-help`}
        />
      </div>
      <p id={`${id}-help`} className="text-sm text-muted-foreground">
        {t('assistant.studio.turn_on_body')}
      </p>
      {studio.save.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t('settings.features.save_failed')}
        </p>
      )}
    </section>
  );
}
