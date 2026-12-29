import { useTranslation } from 'react-i18next';
import { currencyOf } from '@shared/currency';
import { Button } from '@/components/ui/button';
import { FormInput } from '@/components/ui/form';
import { useTenant } from '@/hooks/useTenant';
import type { GiftForm, GiftProblem } from './giftForm';

/**
 * "Add a gift" in a news-and-offers automatic email (owner, 29 Dec 2026): no gift (the start), a
 * discount (each client gets their own code, for their email only, used once) or an offer (the
 * studio's words, no code).
 */
export function GiftSection({
  id,
  form,
  onChange,
  birthday,
  problem,
  disabled,
}: {
  id: string;
  form: GiftForm;
  onChange: (form: GiftForm) => void;
  birthday: boolean;
  problem: GiftProblem | null;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const symbol = new Intl.NumberFormat('en', { style: 'currency', currency: currencyOf(tenant?.currency) })
    .formatToParts(0)
    .find((p) => p.type === 'currency')?.value;
  const set = (patch: Partial<GiftForm>) => onChange({ ...form, ...patch });
  return (
    <fieldset className="space-y-3 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">{t(birthday ? 'auto_emails.gift.legend_birthday' : 'auto_emails.gift.legend')}</legend>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('auto_emails.gift.legend')}>
        {(['none', 'discount', 'offer'] as const).map((type) => (
          <Button
            key={type}
            type="button"
            size="sm"
            variant={form.type === type ? 'primary' : 'secondary'}
            aria-pressed={form.type === type}
            disabled={disabled}
            onClick={() => set({ type })}
          >
            {t(`auto_emails.gift.type_${type}`)}
          </Button>
        ))}
      </div>

      {form.type === 'discount' && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-28">
            <FormInput
              htmlFor={`${id}-gift-value`}
              label={t('auto_emails.gift.value_label')}
              inputMode="decimal"
              value={form.value}
              disabled={disabled}
              error={problem === 'value' ? t(form.unit === 'percent' ? 'auto_emails.gift.value_percent_problem' : 'auto_emails.gift.value_amount_problem') : undefined}
              onChange={(e) => set({ value: e.target.value })}
            />
          </div>
          <div className="flex gap-1 pb-1" role="group" aria-label={t('auto_emails.gift.unit_label')}>
            <Button type="button" size="sm" variant={form.unit === 'percent' ? 'primary' : 'secondary'} aria-pressed={form.unit === 'percent'} disabled={disabled} onClick={() => set({ unit: 'percent' })}>
              %
            </Button>
            <Button type="button" size="sm" variant={form.unit === 'amount' ? 'primary' : 'secondary'} aria-pressed={form.unit === 'amount'} disabled={disabled} onClick={() => set({ unit: 'amount' })}>
              {symbol ?? '₪'}
            </Button>
          </div>
        </div>
      )}

      {form.type === 'offer' && (
        <FormInput
          htmlFor={`${id}-gift-text`}
          label={t('auto_emails.gift.text_label')}
          placeholder={t('auto_emails.gift.text_placeholder')}
          value={form.text}
          maxLength={200}
          disabled={disabled}
          error={problem === 'text' ? t('auto_emails.gift.text_problem') : undefined}
          onChange={(e) => set({ text: e.target.value })}
        />
      )}

      {form.type !== 'none' && (
        <>
          <div className="w-40">
            <FormInput
              htmlFor={`${id}-gift-days`}
              label={t('auto_emails.gift.days_label')}
              type="number"
              min={1}
              max={365}
              value={form.days}
              disabled={disabled}
              error={problem === 'days' ? t('auto_emails.gift.days_problem') : undefined}
              onChange={(e) => set({ days: e.target.value })}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {t(form.type === 'discount' ? 'auto_emails.gift.discount_hint' : 'auto_emails.gift.offer_hint')}
          </p>
        </>
      )}
    </fieldset>
  );
}
