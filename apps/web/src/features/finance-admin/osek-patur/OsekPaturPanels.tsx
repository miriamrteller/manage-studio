import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { formatCalendarDay, formatCurrency, localeFor } from '@shared/format';
import { amountInputFromMinor, parseAmountInput } from '@shared/money';
import { OSEK_PATUR_SOURCES, type OsekPaturState } from '@shared/osekPatur';
import { SavedMark } from '@/components/ui/saved-mark';
import { useSavedField } from '@/hooks/useSavedField';
import { useTenant } from '@/hooks/useTenant';
import { useWorkModes } from '@/hooks/useWorkModes';
import { ELSEWHERE_MAX_MINOR, saveOsekPaturYear } from './osekPaturService';
import { osekPaturQueryKey } from './useOsekPatur';

function SourceLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
      {children}
    </a>
  );
}

/** Checked at these sources on 31 Dec 2026. A sentence with no source is advice, not a rule. */
const FACTS = [
  { key: 'income', source: { href: OSEK_PATUR_SOURCES.law, name: 'source_law_1' } },
  { key: 'back', source: { href: OSEK_PATUR_SOURCES.law, name: 'source_law_59' } },
  { key: 'unsure', source: null },
  { key: 'changes', source: { href: OSEK_PATUR_SOURCES.guide, name: 'source_guide' } },
  { key: 'over', source: { href: OSEK_PATUR_SOURCES.guide, name: 'source_guide' } },
] as const;

/** "Before you pass the limit": what changes, and why not to pass it by accident. */
export function BeforeYouPass() {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <h3 className="font-semibold">{t('osek_patur.info.title')}</h3>
      {FACTS.map(({ key, source }) => (
        <p key={key}>
          <strong>{t(`osek_patur.info.${key}_lead`)}</strong> {t(`osek_patur.info.${key}`)}
          {source && (
            <span className="block text-sm text-gray-700">
              {t('osek_patur.info.source')} <SourceLink href={source.href}>{t(`osek_patur.info.${source.name}`)}</SourceLink>
            </span>
          )}
        </p>
      ))}
    </div>
  );
}

/** What the studio was paid this year outside OpalSwift: one amount that saves itself. */
export function MoneyFromElsewhere({ year, savedMinor }: { year: number; savedMinor: number }) {
  const { t } = useTranslation();
  const id = useId();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const amountOf = (text: string) => {
    const minor = parseAmountInput(text, { allowZero: true });
    return minor !== null && minor <= ELSEWHERE_MAX_MINOR ? minor : null;
  };
  const field = useSavedField({
    saved: amountInputFromMinor(savedMinor),
    draftKey: `osek-patur-elsewhere:${tenant?.id}:${year}`,
    isComplete: (value) => amountOf(value) !== null,
    onSave: async (value) => {
      if (!tenant) throw new Error('Tenant not initialized');
      await saveOsekPaturYear(tenant.id, year, { elsewhere_minor: value === '' ? 0 : amountOf(value) ?? 0 });
      await queryClient.invalidateQueries({ queryKey: osekPaturQueryKey(tenant.id) });
      return { ok: true };
    },
  });
  const wrong = field.status === 'incomplete';

  return (
    <div className="max-w-md space-y-2">
      <h3 className="font-semibold">{t('osek_patur.elsewhere.title', { year })}</h3>
      <p id={`${id}-what`}>{t('osek_patur.elsewhere.what')}</p>
      <div className="flex items-end justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {t('osek_patur.elsewhere.amount')}
        </label>
        <SavedMark show={field.status === 'saved'} />
      </div>
      <div className="relative">
        <span aria-hidden="true" className="absolute inset-y-0 start-3 flex items-center text-gray-600">₪</span>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          className="form-input block w-full ps-8"
          value={field.text}
          aria-invalid={wrong}
          aria-describedby={`${id}-what${wrong ? ` ${id}-wrong` : ''}`}
          onChange={(e) => field.onChange(e.target.value)}
          onBlur={() => void field.save()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void field.save();
          }}
        />
      </div>
      {wrong && (
        <p id={`${id}-wrong`} className="text-sm text-destructive">
          {t('osek_patur.elsewhere.not_amount')}
        </p>
      )}
      {field.status === 'failed' && (
        <p role="alert" className="text-sm text-destructive">
          {t('common.saveFailed')}
        </p>
      )}
      <p className="text-sm text-gray-700">{t('osek_patur.elsewhere.only_here')}</p>
    </div>
  );
}

/** "How this is counted": what is in the sum, what isn't, and where the limit comes from. */
export function HowCounted({ state }: { state: OsekPaturState }) {
  const { t, i18n } = useTranslation();
  const { classes } = useWorkModes();
  const locale = localeFor(i18n.language);
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">{t('osek_patur.links.counted')}</h3>
      <ul className="list-disc space-y-1 ps-5">
        <li>{t('osek_patur.counted.what')}</li>
        <li>{t('osek_patur.counted.all')}</li>
        <li>{t('osek_patur.first_year')}</li>
        <li>{t('osek_patur.counted.guide')}</li>
        <li>
          {t('osek_patur.counted.limit', { year: state.limitYear, amount: formatCurrency(state.limitMinor, 'ILS', locale) })}{' '}
          <SourceLink href={OSEK_PATUR_SOURCES.limit}>{t('osek_patur.counted.source')}</SourceLink>.{' '}
          {t('osek_patur.counted.checked', { date: formatCalendarDay(state.limitCheckedOn, locale) })}
        </li>
      </ul>
      {classes && <p>{t('osek_patur.counted.groups')}</p>}
    </div>
  );
}
