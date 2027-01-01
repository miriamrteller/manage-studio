import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CHOICE_LEGEND } from '@/features/settings/components/choiceStyles';
import { PoweredByTakbull } from './PoweredByTakbull';

/**
 * Sign-up, payments step (owner, 23 Dec 2026): cash, cheque, Bit and bank transfer are always
 * included (a label, not a tick), and one tick asks for card payments too. The tick only
 * remembers the wish: the card account's details are filled in once the studio exists.
 * A business number ticks it (owner, 30 Dec 2026), and the owner can untick it.
 */
export function CardPaymentsWayChoice({
  wantsCards,
  onChange,
  businessNumber,
  children,
}: {
  wantsCards: boolean;
  onChange: (wants: boolean) => void;
  /** The business number's field, right above the tick it changes. */
  businessNumber: ReactNode;
  /** Asked between the ways to pay and the closing note (the invoicing question). */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <fieldset className="space-y-3">
      <legend className={CHOICE_LEGEND}>{t('card_payments.wizard_question')}</legend>
      <div className="rounded-xl border border-border p-4 space-y-1">
        <span className="inline-block rounded-full border border-primary px-2 text-xs font-semibold text-primary">
          {t('card_payments.always_included')}
        </span>
        <p className="font-medium">{t('card_payments.ways_title')}</p>
        <p className="text-sm text-muted-foreground">{t('card_payments.ways_hint')}</p>
      </div>
      {businessNumber}
      <label htmlFor="ss-cards" className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 font-medium">
        <input
          id="ss-cards"
          type="checkbox"
          className="mt-1 size-5 shrink-0"
          checked={wantsCards}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby="ss-cards-hint"
        />
        <span className="min-w-0">{t('card_payments.want_cards')}</span>
      </label>
      <p id="ss-cards-hint" className="-mt-1 ps-12 text-sm text-muted-foreground">{t('card_payments.want_cards_hint')}</p>
      {children}
      <p className="text-sm text-muted-foreground">{t('card_payments.needs_registered')}</p>
      <PoweredByTakbull />
    </fieldset>
  );
}
