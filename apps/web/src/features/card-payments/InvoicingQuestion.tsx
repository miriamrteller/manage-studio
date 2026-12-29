import { useTranslation } from 'react-i18next';
import { INVOICING_ANSWERS, type InvoicingAnswer } from '@shared/cardOnboarding';
import { CHOICE_RADIO } from '@/features/settings/components/choiceStyles';

/**
 * Sign-up, payments step: "Already using invoicing software?" (owner, 29 Dec 2026). Only software
 * that works with OpalSwift is named, and the chosen answer says what happens next.
 */
export function InvoicingQuestion({ answer, onChange }: { answer: InvoicingAnswer; onChange: (answer: InvoicingAnswer) => void }) {
  const { t } = useTranslation();
  return (
    <fieldset className="rounded-xl border border-border p-4" aria-describedby="ss-invoicing-hint">
      <legend className="float-start w-full font-medium">{t('card_payments.invoicing.question')}</legend>
      <p id="ss-invoicing-hint" className="clear-both text-sm text-muted-foreground">{t('card_payments.invoicing.hint')}</p>
      <div className="mt-2">
        {INVOICING_ANSWERS.map((a) => (
          <div key={a}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="radio"
                className={CHOICE_RADIO}
                name="ss-invoicing-answer"
                value={a}
                checked={answer === a}
                aria-describedby={answer === a ? 'ss-invoicing-next' : undefined}
                onChange={() => onChange(a)}
              />
              <span className={answer === a ? 'font-medium' : undefined}>{t(`card_payments.invoicing.${a}`)}</span>
            </label>
            {answer === a && (
              <p id="ss-invoicing-next" className="ps-8 pb-1 text-sm text-muted-foreground">{t(`card_payments.invoicing.${a}_next`)}</p>
            )}
          </div>
        ))}
      </div>
      <p className="pt-1 text-sm text-muted-foreground">{t('card_payments.invoicing.later')}</p>
    </fieldset>
  );
}
