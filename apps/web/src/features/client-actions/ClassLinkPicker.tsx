import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { formatAgeRange } from '@/features/enrolment/lib/check-requirements';
import { localeFor } from '@shared/format';

export interface PickableClass {
  id: string;
  name: string;
  day_of_week?: number | null;
  start_time?: string | null;
  end_time?: string | null;
  min_age?: number | null;
  max_age?: number | null;
  /** The term the class runs in: an enrol link with one class opens enrolment with it picked. */
  season_id?: string | null;
}

/** Pure: "Wednesday 16:30–17:15" in the admin's language (empty parts left out). */
export function classWhen(c: PickableClass, locale: string): string {
  const day =
    c.day_of_week != null
      ? new Intl.DateTimeFormat(localeFor(locale), { weekday: 'long', timeZone: 'UTC' }).format(
          new Date(Date.UTC(2023, 0, 1 + c.day_of_week)),
        )
      : '';
  const time = c.start_time ? `${c.start_time.slice(0, 5)}${c.end_time ? `–${c.end_time.slice(0, 5)}` : ''}` : '';
  return [day, time].filter(Boolean).join(' ');
}

/**
 * Choose the classes a class link shows (owner, 2 Dec 2026: see and choose, more than one):
 * one card per class, the suggested ones ticked first.
 */
export function ClassLinkPicker({
  classes,
  selected,
  onChange,
  legend,
  hint,
  notes,
  disabledIds,
}: {
  classes: PickableClass[];
  selected: string[];
  onChange: (ids: string[]) => void;
  /** Other wording (e.g. the trial classes); defaults to the class link's. */
  legend?: string;
  hint?: string;
  /** A line under a class, e.g. its trial day and places left. */
  notes?: Record<string, string>;
  /** Classes shown but not tickable (e.g. already enrolled). */
  disabledIds?: string[];
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const toggle = (classId: string, on: boolean) =>
    onChange(on ? [...selected, classId] : selected.filter((x) => x !== classId));

  return (
    <fieldset className="space-y-2" aria-describedby={`${id}-hint`}>
      <legend className="text-sm font-medium">{legend ?? t('client_actions.link.which_classes')}</legend>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {hint ?? t('client_actions.link.which_classes_hint')}
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {classes.map((c) => {
          const off = disabledIds?.includes(c.id) ?? false;
          const on = !off && selected.includes(c.id);
          const note = notes?.[c.id];
          const ages = formatAgeRange(c.min_age ?? null, c.max_age ?? null);
          return (
            <li key={c.id}>
              <label
                htmlFor={`${id}-${c.id}`}
                className={`grid grid-cols-[auto_1fr] gap-x-2 rounded-lg border p-3 text-sm ${off ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${on ? 'border-primary bg-primary/5' : 'border-gray-200'}`}
              >
                <input
                  id={`${id}-${c.id}`}
                  type="checkbox"
                  className="mt-0.5 row-span-2 rounded border-gray-300"
                  checked={on}
                  disabled={off}
                  onChange={(e) => toggle(c.id, e.target.checked)}
                />
                <span className="font-medium">{c.name}</span>
                <span className="col-start-2 text-xs text-muted-foreground">
                  {[classWhen(c, i18n.language), ages ? t('client_actions.link.ages', { ages }) : null, note ?? null].filter(Boolean).join(' · ')}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
