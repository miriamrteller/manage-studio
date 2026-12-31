import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Info } from 'lucide-react';
import { formatCurrency, localeFor } from '@shared/format';
import { osekPaturMonthName, osekPaturTitle, type OsekPaturState, type OsekPaturStep } from '@shared/osekPatur';
import { useTenant } from '@/hooks/useTenant';
import { aboutUnder, OsekPaturMonths } from './OsekPaturMonths';
import { BeforeYouPass, HowCounted, MoneyFromElsewhere } from './OsekPaturPanels';
import { saveOsekPaturYear } from './osekPaturService';
import { osekPaturQueryKey, type OsekPatur } from './useOsekPatur';

const LOOK: Record<OsekPaturStep, { box: string; bar: string }> = {
  calm: { box: 'border-gray-200 bg-white', bar: 'bg-primary' },
  close: { box: 'border-amber-300 bg-amber-50', bar: 'bg-amber-700' },
  soon: { box: 'border-orange-300 bg-orange-50', bar: 'bg-orange-700' },
  over: { box: 'border-red-300 bg-red-50', bar: 'bg-red-700' },
};

/** The warning's heading in words: on the card, and the same line on Home. */
export function useOsekPaturHeading(): (state: OsekPaturState) => string {
  const { t, i18n } = useTranslation();
  return (state) =>
    t(`osek_patur.title.${osekPaturTitle(state)}`, {
      year: state.year,
      month: osekPaturMonthName(state.passesInMonth ?? 12, localeFor(i18n.language)),
    });
}

type Panel = 'info' | 'elsewhere' | 'counted';
const LINK = 'inline-flex min-h-6 items-center gap-1 font-medium text-primary underline underline-offset-2';

/**
 * How close the studio is to the osek patur limit (owner yes, 31 Dec 2026). A warning stands at the
 * top of Finance with the months open; with nothing to warn about, or once hidden, it is a quiet box
 * under the figures and the months open from a link.
 */
export function OsekPaturCard({
  osekPatur,
  onHidden,
  focusHeading = false,
}: {
  osekPatur: OsekPatur;
  /** "Hide for now" is saved: the page moves the box, and puts the keyboard on its heading. */
  onHidden?: () => void;
  focusHeading?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const heading = useOsekPaturHeading();
  const { state, hidden, owedMinor } = osekPatur;
  const { step } = state;
  const loud = step !== 'calm' && !hidden;
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusHeading) headingRef.current?.focus();
  }, [focusHeading]);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [monthsOpen, setMonthsOpen] = useState(false);
  const locale = localeFor(i18n.language);
  const money = (minor: number) => formatCurrency(minor, 'ILS', locale);

  const hide = useMutation({
    mutationFn: () => saveOsekPaturYear(tenant!.id, state.year, { hidden_step: step }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: osekPaturQueryKey(tenant?.id) });
      onHidden?.();
    },
  });

  const panelLink = (name: Panel, label: string, icon?: ReactNode) => (
    <button
      type="button"
      className={LINK}
      aria-expanded={panel === name}
      aria-controls={`${id}-panel`}
      onClick={() => setPanel(panel === name ? null : name)}
    >
      {icon}
      {label}
    </button>
  );
  const statusLink = (label: string) => (
    <Link to="/admin/settings?tab=legal" className={LINK}>
      {label}
    </Link>
  );

  return (
    <section className={`space-y-3 rounded-lg border p-4 text-gray-900 ${LOOK[step].box}`} aria-labelledby={`${id}-title`} data-step={step}>
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1} className="text-lg font-semibold">
        {heading(state)}
      </h2>
      <div>
        <div
          role="meter"
          aria-label={t('osek_patur.bar_label', { percent: state.percent })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(100, state.percent)}
          className="h-3 overflow-hidden rounded-full bg-gray-200"
        >
          <div className={`h-full rounded-full ${LOOK[step].bar}`} style={{ width: `${Math.min(100, state.percent)}%` }} />
        </div>
        <p className="mt-1 flex flex-wrap justify-between gap-x-4">
          <span>
            <strong>{money(state.totalMinor)}</strong> {t('osek_patur.received')}
          </span>
          <span>{t('osek_patur.limit', { amount: money(state.limitMinor) })}</span>
        </p>
      </div>

      <div className="space-y-1">
        {step === 'calm' && <p>{t('osek_patur.calm_received')}</p>}
        {step === 'calm' && state.pace && (
          <p>
            {state.pace.passesInMonth
              ? t('osek_patur.calm_passes', { month: osekPaturMonthName(state.pace.passesInMonth, locale) })
              : // A first year may be counted another way, so it isn't said to be under the limit.
                t(state.pace.fromMonth > 1 ? 'osek_patur.calm_year_end_first' : 'osek_patur.calm_year_end', { amount: money(aboutUnder(state.pace.yearEndMinor, state.limitMinor)) })}
          </p>
        )}
        {step === 'close' && <p>{t('osek_patur.close_text', { percent: state.percent, left: money(state.leftMinor) })}</p>}
        {step === 'soon' && owedMinor > 0 && <p>{t('osek_patur.soon_owed', { amount: money(owedMinor) })}</p>}
        {step === 'soon' && <p>{t('osek_patur.soon_text')}</p>}
        {step === 'over' && <p>{t('osek_patur.over_text')}</p>}
        {state.limitYear !== state.year && (
          <p className="text-sm text-gray-700">{t('osek_patur.old_limit', { year: state.year, limitYear: state.limitYear })}</p>
        )}
        {/* No money here at the start of the year: it may have opened since. */}
        {state.pace && state.pace.fromMonth > 1 && <p className="text-sm text-gray-700">{t('osek_patur.first_year')}</p>}
        {osekPatur.owedFailed && <p className="text-sm text-gray-700">{t('osek_patur.owed_failed')}</p>}
      </div>

      {(loud || monthsOpen) && <OsekPaturMonths state={state} elsewhere={osekPatur.elsewhereMinor > 0} />}

      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {!loud && (
          <button type="button" className={LINK} aria-expanded={monthsOpen} onClick={() => setMonthsOpen(!monthsOpen)}>
            {t(monthsOpen ? 'osek_patur.links.hide_months' : 'osek_patur.links.see_months')}
          </button>
        )}
        {panelLink('info', t('osek_patur.links.info'), <Info aria-hidden size={16} />)}
        {step === 'over' && statusLink(t('osek_patur.links.already_murshe'))}
        {panelLink('elsewhere', t('osek_patur.links.elsewhere'))}
        {panelLink('counted', t('osek_patur.links.counted'))}
        {loud && (
          <button type="button" className={LINK} disabled={hide.isPending} onClick={() => hide.mutate()}>
            {t('osek_patur.links.hide')}
          </button>
        )}
        {step !== 'over' && statusLink(t('osek_patur.links.change_status'))}
      </div>
      {hide.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t('osek_patur.links.hide_failed')}
        </p>
      )}

      <div id={`${id}-panel`} hidden={!panel} className="rounded-lg border border-gray-200 bg-white p-4">
        {panel === 'info' && <BeforeYouPass />}
        {panel === 'elsewhere' && <MoneyFromElsewhere year={state.year} savedMinor={osekPatur.elsewhereMinor} />}
        {panel === 'counted' && <HowCounted state={state} />}
      </div>
    </section>
  );
}
