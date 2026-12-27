import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { OwnColumn } from './ownColumnsService';

/**
 * "Choose columns" on the Clients list: tick which of the studio's own columns show. A
 * native disclosure, so it opens with the keyboard and closes with a second press.
 */
export function ChooseOwnColumns({
  columns,
  chosen,
  onToggle,
}: {
  columns: readonly OwnColumn[];
  chosen: readonly OwnColumn[];
  onToggle: (id: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  if (columns.length === 0) return null;
  return (
    <details className="relative">
      <summary className="cursor-pointer list-none rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium hover:bg-gray-50">
        {t('own_columns.choose_columns')}
        {chosen.length > 0 && ` (${chosen.length})`}
      </summary>
      <fieldset
        aria-labelledby={`${id}-legend`}
        className="absolute z-20 mt-1 w-64 space-y-1 rounded-md border border-gray-200 bg-white p-3 shadow-lg end-0"
      >
        <legend id={`${id}-legend`} className="mb-1 text-xs text-gray-500">
          {t('own_columns.choose_hint')}
        </legend>
        {columns.map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={chosen.some((x) => x.id === c.id)} onChange={() => onToggle(c.id)} />
            <span dir="auto">{c.name}</span>
          </label>
        ))}
      </fieldset>
    </details>
  );
}
