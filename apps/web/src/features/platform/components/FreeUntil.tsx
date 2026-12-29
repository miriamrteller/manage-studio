import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCalendarDay, localeFor } from '@shared/format';
import { FREE_UNTIL_MONTHS, moreFreeUntil } from '@shared/platformPlan';
import { studioDate } from '@shared/studioTime';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useSetFreeUntil, useStudioFreeTime } from '../hooks/useFeatureAdmin';

/**
 * Platform → Features, under the chosen studio: "Free until" (owner, 29 Dec 2026). A friend trying
 * OpalSwift keeps everything free to the end of that day, then is asked to choose a plan at the
 * price it signed up for. Only for a studio on a free trial: one on a plan, or one OpalSwift set up
 * with no end date, just says so.
 */
export function FreeUntil({ tenantId }: { tenantId: string }) {
  const { t, i18n } = useTranslation();
  const free = useStudioFreeTime(tenantId);
  const save = useSetFreeUntil(tenantId);
  const [typed, setTyped] = useState<string | null>(null);

  if (free.isError) return <p role="alert" className="text-sm text-red-700">{t('platform_features.free_until.load_failed')}</p>;
  if (!free.data) return null;
  if (free.data.card_last4) return <p className="text-sm">{t('platform_features.free_until.on_plan')}</p>;
  if (!free.data.trial_ends_at) return <p className="text-sm">{t('platform_features.free_until.no_end')}</p>;

  const today = studioDate();
  const saved = studioDate(new Date(free.data.trial_ends_at));
  const day = typed ?? saved;
  const changed = day !== saved;
  const usable = day > today;
  return (
    <div className="space-y-2">
      <label htmlFor="free-until" className="block text-sm font-medium">
        {t('platform_features.free_until.label')}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-44">
          <Input
            id="free-until"
            type="date"
            value={day}
            min={today}
            aria-describedby="free-until-hint"
            onChange={(e) => {
              save.reset();
              setTyped(e.target.value);
            }}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            save.reset();
            setTyped(moreFreeUntil(today, saved));
          }}
        >
          {t('platform_features.free_until.more', { months: FREE_UNTIL_MONTHS })}
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={!changed || !usable || save.isPending}
          isLoading={save.isPending}
          onClick={() => save.mutate(day, { onSuccess: () => setTyped(null) })}
        >
          {t('common.save')}
        </Button>
        {save.isSuccess && !changed && <span role="status" className="text-sm">{t('platform_features.free_until.saved')}</span>}
      </div>
      {changed && !usable && day !== '' && (
        <p role="alert" className="text-sm text-red-700">{t('platform_features.free_until.later_day')}</p>
      )}
      {save.isError && <p role="alert" className="text-sm text-red-700">{t('platform_features.free_until.save_failed')}</p>}
      <p id="free-until-hint" className="max-w-2xl text-sm text-muted-foreground">
        {t(saved > today ? 'platform_features.free_until.now' : 'platform_features.free_until.ended', {
          date: formatCalendarDay(saved, localeFor(i18n.language)),
        })}{' '}
        {t('platform_features.free_until.hint')}
      </p>
    </div>
  );
}
