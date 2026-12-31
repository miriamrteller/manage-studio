import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { sessionStore } from '@/lib/browserStorage';
import { formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { usePlanPause } from './planPause';

/**
 * The kind note on admin pages in the first two weeks after a studio stopped paying (owner,
 * 31 Dec 2026: "keep every single interaction friendly and caring", "warn in enough time"). It
 * says what happens next and when, with one link to pay. Information only: it can be closed, and
 * comes back at the next step.
 */
const DISMISS_KEY = 'plan-pause-note-dismissed';

export function PauseNote() {
  const { t, i18n } = useTranslation();
  const { access, steps, unpaidPlan } = usePlanPause();
  const key = `${access}:${steps?.newWork ?? ''}`;
  const [dismissed, setDismissed] = useState(() => sessionStore.getItem(DISMISS_KEY));
  if (!steps || (access !== 'unpaid' && access !== 'limited') || dismissed === key) return null;
  const day = (iso: string) => formatDate(iso, localeFor(i18n.language), { timeZone: STUDIO_TIME_ZONE });
  const reason = unpaidPlan ? 'unpaid' : 'stopped';

  return (
    <Alert
      variant="warning"
      role="note"
      className="mx-4 mt-4"
      dismissLabel={t('plan_pause.dismiss')}
      onDismiss={() => {
        sessionStore.setItem(DISMISS_KEY, key);
        setDismissed(key);
      }}
    >
      <p className="text-sm">
        <strong className="font-semibold">{t(`plan_pause.${reason}_title`)}</strong>{' '}
        {access === 'unpaid'
          ? t('plan_pause.week_one', { date: day(steps.newWork) })
          : t('plan_pause.week_two', { date: day(steps.admin) })}{' '}
        <Link to="/admin/settings/payments" className="font-medium underline">
          {t(unpaidPlan ? 'plan_pause.update_card' : 'plan_pause.choose_plan')}
        </Link>{' '}
        {t('plan_pause.help')}
      </p>
    </Alert>
  );
}
