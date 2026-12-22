import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCurrency } from '@shared/format';
import { parseAmountInput } from '@shared/money';

export type PaidMode = 'all' | 'part';

/** Pure: what was paid: all of it, or what was typed for a part (null until it is a valid amount). */
export function paidAmountMinor(mode: PaidMode, fullMinor: number, partText: string): number | null {
  return mode === 'all' ? fullMinor : parseAmountInput(partText);
}

/** Pure: what will still be owed after this payment (0 once it covers it all). */
export function owedAfterMinor(fullMinor: number, paidMinor: number | null): number {
  return paidMinor == null ? 0 : Math.max(0, fullMinor - paidMinor);
}

/**
 * "How much did they pay?" on Record payment (owner, 22 Dec 2026): All of it (the amount is
 * filled in, one tap as before) or Part of it (type the amount; it says what will still be owed,
 * which stays under Owes). Nothing is required and nothing blocks.
 */
export function PaidAmountChoice({
  fullMinor,
  currency,
  mode,
  onMode,
  partText,
  onPartText,
  afterPart,
}: {
  fullMinor: number;
  currency: string;
  mode: PaidMode;
  onMode: (mode: PaidMode) => void;
  partText: string;
  onPartText: (text: string) => void;
  /** With Part of it: what the customer gets now (a class card starts, an order is paid). */
  afterPart?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const money = (minor: number) => formatCurrency(minor, currency, i18n.language);
  const paid = paidAmountMinor(mode, fullMinor, partText);
  const left = owedAfterMinor(fullMinor, paid);
  const option = (value: PaidMode, label: string, amount?: string) => (
    <label
      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
        mode === value ? 'border-primary bg-primary/5 font-medium' : 'border-border'
      }`}
    >
      <input type="radio" name={`${id}-paid`} value={value} checked={mode === value} onChange={() => onMode(value)} />
      <span>{label}</span>
      {amount && <span className="ms-auto text-muted-foreground">{amount}</span>}
    </label>
  );

  return (
    <fieldset className="space-y-2" data-testid="paid-amount-choice">
      <legend className="mb-1 text-sm">{t('finance.record_payment.choice.question')}</legend>
      {option('all', t('finance.record_payment.choice.all'), money(fullMinor))}
      {option('part', t('finance.record_payment.choice.part'))}
      {mode === 'part' && (
        <div className="space-y-1">
          <label className="block text-sm">
            {t('finance.record_payment.choice.amount', { currency })}
            <input
              className="mt-1 w-full rounded border border-border px-3 py-2"
              inputMode="decimal"
              dir="ltr"
              value={partText}
              aria-invalid={partText.trim() !== '' && paid == null}
              aria-describedby={`${id}-left`}
              onChange={(e) => onPartText(e.target.value)}
            />
          </label>
          <p
            id={`${id}-left`}
            className={
              paid != null && left > 0
                ? 'rounded border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900'
                : 'text-xs text-muted-foreground'
            }
            aria-live="polite"
          >
            {partText.trim() !== '' && paid == null
              ? t('finance.record_payment.amount_invalid')
              : paid != null && left > 0
                ? t('finance.record_payment.choice.left', { amount: money(left) })
                : ''}
          </p>
          {afterPart && <p className="text-xs text-muted-foreground">{afterPart}</p>}
        </div>
      )}
    </fieldset>
  );
}
