import { createContext, useContext } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { newWorkPaused, type PauseStep, type TrialAccess } from '@shared/platformPlan';

/**
 * Where a studio that stopped paying stands (owner, 31 Dec 2026, PAUSE_STEP_DAYS), for the admin
 * pages inside TrialEndedGate. "open" everywhere else, so nothing is ever paused by mistake.
 */
export interface PlanPause {
  access: TrialAccess;
  /** When each step starts (ISO), or null while the studio is paying. */
  steps: Record<PauseStep, string> | null;
  /** The plan stopped because its card was declined (not a trial or a cancelled plan). */
  unpaidPlan: boolean;
}

const OPEN: PlanPause = { access: 'open', steps: null, unpaidPlan: false };
export const PlanPauseContext = createContext<PlanPause>(OPEN);

export function usePlanPause(): PlanPause {
  return useContext(PlanPauseContext);
}

/** True from the first pause step: no new clients, classes, projects, imports or group emails. */
export function useNewWorkPaused(): boolean {
  return newWorkPaused(usePlanPause().access);
}

/**
 * Shown in place of a form that would add new work (a client, a class, a project, an import or a
 * group email) during the first pause step: kind, short, and one tap from paying. Everything to do
 * with existing clients and money keeps working, so it never stands in front of a payment.
 */
export function NewWorkPausedNote({ className = '' }: { className?: string }) {
  const { t, i18n } = useTranslation();
  const { steps, unpaidPlan } = usePlanPause();
  const adminDay = steps ? formatDate(steps.admin, localeFor(i18n.language), { timeZone: STUDIO_TIME_ZONE }) : null;
  return (
    <Alert variant="warning" role="note" className={className}>
      <div className="space-y-2 text-sm">
      <p className="font-semibold">{t('plan_pause.new_work_title')}</p>
      <p>{t('plan_pause.new_work_body')}</p>
      {adminDay && <p>{t('plan_pause.next_step', { date: adminDay })}</p>}
      <p>
        <Link to="/admin/settings/payments" className="font-medium underline">
          {t(unpaidPlan ? 'plan_pause.update_card' : 'plan_pause.choose_plan')}
        </Link>{' '}
        {t('plan_pause.help')}
      </p>
      </div>
    </Alert>
  );
}
