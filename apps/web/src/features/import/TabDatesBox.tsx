import { useId, useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { formatCalendarDay, localeFor } from '@shared/format';
import { otherOrder, type DateOrder } from './sheetDates';
import type { TabDatesState } from './useTabDates';

const ORDERS: DateOrder[] = ['day', 'month'];
const LOOKS: Record<DateOrder, string> = { day: '31/12/2026', month: '12/31/2026' };

/**
 * "How are the dates in this tab written?" (owner, 30 Dec 2026): at the top of the tab, never
 * folded, day first unless the studio changes it, with one of the tab's own dates read out loud.
 * What doesn't fit is asked about politely; nothing here stops the import.
 */
export function TabDatesBox({
  dates,
  manyTabs,
  busy,
  children,
}: {
  dates: TabDatesState;
  manyTabs: boolean;
  /** The tab is going in: its answers stay as they are. */
  busy: boolean;
  children?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const name = useId();
  const box = useRef<HTMLFieldSetElement>(null);
  /** "No, only those": asked once for each order. */
  const [misfitsMeant, setMisfitsMeant] = useState<DateOrder | null>(null);
  const { found, order } = dates;
  const day = (iso: string) => formatCalendarDay(iso, localeFor(i18n.language), { month: 'long' });

  // The note with the pressed button goes away: the keyboard stays here.
  const answer = (act: () => void) => {
    act();
    requestAnimationFrame(() => box.current?.querySelector<HTMLInputElement>('input:checked')?.focus());
  };

  const { misfits, turned } = found;
  const turnedBack = turned && dates.turnBack && (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" role="status">
      <span>{t('import_page.dates.turned_back', { count: turned.count, date: day(turned.typed) })}</span>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => answer(() => dates.setTurnBack(false))}>
        {t('import_page.dates.turned_undo')}
      </Button>
    </p>
  );

  if (!found.example) {
    return (
      <>
        {turnedBack}
        {!turnedBack && found.spreadsheetDate && (
          <p className="text-sm text-gray-600">
            <Trans i18nKey="import_page.dates.spreadsheet" values={{ date: day(found.spreadsheetDate) }} components={{ b: <strong /> }} />
          </p>
        )}
        {children}
      </>
    );
  }

  const other = otherOrder(order);
  return (
    <fieldset ref={box} disabled={busy} className="min-w-0 rounded-lg border border-border bg-background p-4 text-sm" data-testid="tab-dates">
      {/* A legend sits on the border: the words are shown below it, inside the box. */}
      <legend className="sr-only">{t('import_page.dates.question')}</legend>
      <div className="space-y-3">
        <p aria-hidden className="text-base font-semibold">
          {t('import_page.dates.question')}
        </p>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
          {ORDERS.map((o) => (
            <label
              key={o}
              className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-2 py-2 sm:gap-3 sm:px-3 ${order === o ? 'border-primary bg-[var(--tint-primary-05)] ring-1 ring-primary' : 'border-border'}`}
            >
              <input type="radio" name={name} value={o} checked={order === o} onChange={() => dates.setOrder(o)} />
              <span className="whitespace-nowrap">{t(`import_page.dates.${o}`)}</span>
              <span className="ms-auto text-gray-600">
                <bdi dir="ltr">{LOOKS[o]}</bdi>
              </span>
            </label>
          ))}
        </div>
        <div role="status" className="space-y-1">
          <p>
            <Trans
              i18nKey="import_page.dates.example"
              values={{ text: found.example.text, date: day(found.example.date) }}
              components={{ d: <bdi dir="ltr" />, b: <strong /> }}
            />
          </p>
          {manyTabs && order === 'month' && <p className="text-sm text-gray-600">{t('import_page.dates.other_tabs')}</p>}
        </div>

        {misfits && misfitsMeant !== order && (
          <DateNote
            detail={t('import_page.dates.misfits_detail', { count: misfits.count, date: day(misfits.date) })}
            actions={
              <>
                <Button type="button" variant="outline" size="sm" onClick={() => answer(() => dates.setOrder(other))}>
                  {t(`import_page.dates.misfits_yes_${other}`)}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => answer(() => setMisfitsMeant(order))}>
                  {t('import_page.dates.misfits_no', { count: misfits.count })}
                </Button>
              </>
            }
          >
            <Trans
              i18nKey={`import_page.dates.misfits_${other}`}
              count={misfits.count}
              values={{ text: misfits.text }}
              components={{ d: <bdi dir="ltr" /> }}
            />
          </DateNote>
        )}

        {turned && dates.turnBack === undefined && (
          <DateNote
            actions={
              <>
                <Button type="button" variant="outline" size="sm" onClick={() => answer(() => dates.setTurnBack(true))}>
                  {t('import_page.dates.turn_back')}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => answer(() => dates.setTurnBack(false))}>
                  {t('import_page.dates.turn_leave')}
                </Button>
              </>
            }
          >
            <Trans
              i18nKey="import_page.dates.turned"
              count={turned.count}
              values={{ kept: day(turned.kept), typed: day(turned.typed) }}
              components={{ b: <strong /> }}
            />
          </DateNote>
        )}
        {turnedBack}
        {children}
      </div>
    </fieldset>
  );
}

/** A polite question or note under the date choice, with what to press. */
export function DateNote({ children, detail, actions }: { children: ReactNode; detail?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="space-y-2 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="note">
      <p>{children}</p>
      {detail && <p>{detail}</p>}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
