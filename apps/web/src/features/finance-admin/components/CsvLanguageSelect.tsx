import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { languageOf, type Language } from '@shared/i18n/languages';

/** "File language: עברית / English" next to a CSV download. */
export function CsvLanguageSelect({
  value,
  onChange,
}: {
  value: Language;
  onChange: (value: Language) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <label className="block text-sm" htmlFor={id}>
      <span className="mb-1 block font-medium">{t('finance.csv.language')}</span>
      <select
        id={id}
        className="rounded border px-3 py-2"
        value={value}
        onChange={(e) => onChange(languageOf(e.target.value))}
      >
        <option value="he">עברית</option>
        <option value="en">English</option>
      </select>
    </label>
  );
}
