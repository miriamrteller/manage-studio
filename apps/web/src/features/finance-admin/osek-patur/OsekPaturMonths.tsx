import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCurrency, localeFor } from '@shared/format';
import { osekPaturMonthName, type OsekPaturMonth, type OsekPaturState } from '@shared/osekPatur';

/** A pace is a guess, so it is said in round thousands. */
const ROUND_TO_MINOR = 100_000;
const aboutMinor = (minor: number) => Math.round(minor / ROUND_TO_MINOR) * ROUND_TO_MINOR;
/** The same for an amount under the limit: rounding never takes it over. */
export const aboutUnder = (minor: number, limitMinor: number) => Math.min(aboutMinor(minor), Math.floor(limitMinor / ROUND_TO_MINOR) * ROUND_TO_MINOR);

const SOLID = 'bg-primary';
/** Stripes, so "at this pace" never looks like money that came in, whatever the studio's colour. */
const stripes = (ink: string) => ({
  backgroundImage: `repeating-linear-gradient(135deg, ${ink} 0 2px, transparent 2px 7px)`,
  borderColor: ink,
});
const PACE_INK = 'var(--color-primary-ink)';
const PASSES_INK = 'var(--color-warning-active)';

/**
 * The year adding up, month by month: what came in (solid), where this pace leads (striped) and the
 * limit (dashed). The month that passes the limit stands out. Every figure is in the table too.
 */
export function OsekPaturMonths({ state, elsewhere }: { state: OsekPaturState; elsewhere: boolean }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const locale = localeFor(i18n.language);
  const [table, setTable] = useState(false);
  const [looking, setLooking] = useState<number | null>(null);
  const money = (minor: number) => formatCurrency(minor, 'ILS', locale);
  const name = (month: number, style?: 'short') => osekPaturMonthName(month, locale, style);

  const top = Math.max(state.limitMinor * 1.15, ...state.months.map((m) => m.paceMinor ?? m.receivedMinor ?? 0));
  const height = (minor: number) => `${(Math.max(0, minor) / top) * 100}%`;
  const line = (m: OsekPaturMonth) => {
    const words = { month: name(m.month), amount: money(m.receivedMinor ?? 0), pace: money(aboutMinor(m.paceMinor ?? 0)) };
    if (m.receivedMinor === null) return m.paceMinor === null ? null : t('osek_patur.months.ahead', words);
    return t(m.paceMinor === null ? 'osek_patur.months.so_far' : 'osek_patur.months.so_far_pace', words);
  };
  const looked = looking === null ? null : line(state.months[looking - 1]);

  return (
    <section className="space-y-2" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="font-semibold">
        {t('osek_patur.months.title')}
      </h3>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <li className="inline-flex items-center gap-2">
          <span aria-hidden className={`h-3 w-3.5 rounded-sm ${SOLID}`} />
          {t('osek_patur.months.received')}
        </li>
        {state.pace && (
          <li className="inline-flex items-center gap-2">
            <span aria-hidden className="h-3 w-3.5 rounded-sm border" style={stripes(PACE_INK)} />
            {t('osek_patur.months.pace')}
          </li>
        )}
        <li className="inline-flex items-center gap-2">
          <span aria-hidden className="w-5 border-t-2 border-dashed border-gray-900" />
          {t('osek_patur.months.limit', { amount: money(state.limitMinor) })}
        </li>
      </ul>

      {/* The table says the same, so a screen reader is sent there and not through twelve bars. */}
      <div aria-hidden="true" onPointerLeave={() => setLooking(null)}>
        <p className="min-h-5 text-sm text-gray-700">{looked}</p>
        <div className="relative flex h-44 items-end gap-1 border-b border-gray-400 sm:gap-3">
          {state.months.map((m) => {
            const passes = m.month === state.passesInMonth;
            const ink = passes ? PASSES_INK : PACE_INK;
            return (
              <div
                key={m.month}
                className="relative flex h-full flex-1 items-end justify-center"
                data-month={m.month}
                onPointerEnter={() => setLooking(m.month)}
                onPointerDown={() => setLooking(m.month)}
              >
                {m.paceMinor !== null && (
                  <span
                    className={`absolute bottom-0 w-full max-w-9 rounded-t border ${passes ? 'border-2' : ''}`}
                    style={{ height: height(m.paceMinor), ...stripes(ink) }}
                  />
                )}
                {m.receivedMinor !== null && (
                  <span
                    className={`absolute bottom-0 w-full max-w-9 rounded-t ${passes && state.step === 'over' ? 'bg-warning-dark' : SOLID}`}
                    style={{ height: height(m.receivedMinor) }}
                  />
                )}
              </div>
            );
          })}
          <span className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-gray-900" style={{ bottom: height(state.limitMinor) }} />
        </div>
        <div className="flex gap-1 pt-1 text-center text-[0.6875rem] sm:gap-3 sm:text-xs">
          {state.months.map((m) => (
            <span key={m.month} className={`min-w-0 flex-1 ${m.month === state.passesInMonth ? 'font-bold text-warning-dark' : 'text-gray-700'}`}>
              {name(m.month, 'short')}
            </span>
          ))}
        </div>
      </div>

      <p className="text-sm text-gray-700">
        {state.pace ? t(elsewhere && state.pace.fromMonth > 1 ? 'osek_patur.months.average_here' : 'osek_patur.months.average', { month: name(state.pace.fromMonth) }) : t('osek_patur.months.no_pace')}{' '}
        {elsewhere && t('osek_patur.months.elsewhere')}
      </p>
      <button
        type="button"
        className="min-h-6 text-sm font-medium text-primary underline underline-offset-2"
        aria-expanded={table}
        aria-controls={`${id}-table`}
        onClick={() => setTable(!table)}
      >
        {t('osek_patur.links.table')}
      </button>
      <div id={`${id}-table`} hidden={!table} className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('osek_patur.months.title')}</caption>
          <thead>
            <tr>
              <th scope="col" className="px-2 py-1 text-start">{t('osek_patur.months.col_month')}</th>
              <th scope="col" className="px-2 py-1 text-start">{t('osek_patur.months.col_received')}</th>
              {state.pace && <th scope="col" className="px-2 py-1 text-start">{t('osek_patur.months.col_pace')}</th>}
            </tr>
          </thead>
          <tbody>
            {state.months.map((m) => (
              <tr key={m.month} className={m.month === state.passesInMonth ? 'font-bold' : ''}>
                <th scope="row" className="px-2 py-1 text-start font-[inherit]">{name(m.month)}</th>
                <td className="px-2 py-1">{m.receivedMinor === null ? '–' : money(m.receivedMinor)}</td>
                {state.pace && <td className="px-2 py-1">{m.paceMinor === null ? '–' : money(aboutMinor(m.paceMinor))}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
