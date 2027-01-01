import { useState, type FormEvent } from 'react';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import {
  fetchFounderPrices,
  fetchFounderStep,
  saveFounderStep,
  setFounderNextPrice,
  type FounderPriceRow,
} from '@/features/platform/services/founderPriceService';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { formatCalendarDay, formatCurrency, localeFor } from '@shared/format';
import { majorToMinor, minorToMajor } from '@shared/money';
import {
  FOUNDER_SOFT_STEP_DEFAULT,
  founderNextPrice,
  founderPriceChangeAllowed,
  founderSoftStep,
  JOINING_PRICE_REMINDER_DAYS,
  addDaysToDay,
  PLAN_PRICE_AGOROT,
  type FounderNextPrice,
} from '@shared/platformPlan';

/** The link in the owner's reminder email: ?founder=<studio id> opens that founder's choice. */
export const FOUNDER_PARAM = 'founder';

/**
 * Platform → Billing → Founders (owner, 29 Dec 2026: "decide near the end, offer soft step up").
 * Each founder whose price is ending, what they pay next, and the soft step used when nothing is
 * chosen in time. The owner is emailed FOUNDER_OWNER_REMINDER_DAYS before; the founder is told
 * JOINING_PRICE_REMINDER_DAYS before, and after that a price can only be lowered.
 */
export function FounderPrices() {
  const { t, i18n } = useTranslation();
  const step = useQuery({ queryKey: queryKeys.platformFounderStep(), queryFn: fetchFounderStep });
  const founders = useQuery({ queryKey: queryKeys.platformFounderPrices(), queryFn: fetchFounderPrices });
  // Read once: the reminder email's link opens the page itself.
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(window.location.search).get(FOUNDER_PARAM));
  const money = (agorot: number) => formatCurrency(agorot, 'ILS', i18n.language);
  const day = (d: string) => formatCalendarDay(d, localeFor(i18n.language));
  const soft = founderSoftStep(step.data ?? null);
  const failed = step.error ?? founders.error;

  return (
    <section id="founders" className="space-y-4 max-w-2xl" aria-labelledby="founders-title">
      <h2 id="founders-title" className="text-lg font-semibold">{t('platform_billing.founders_title')}</h2>
      <p className="text-sm text-muted-foreground">{t('platform_billing.founders_hint', { normal: money(PLAN_PRICE_AGOROT.month) })}</p>
      {failed && <p role="alert" className="text-sm text-destructive">{friendlyError(failed, t)}</p>}
      {step.isSuccess && step.data && <SoftStepForm key={JSON.stringify(step.data)} saved={soft} />}
      {founders.isSuccess && founders.data.length === 0 && (
        <p className="text-sm">{t('platform_billing.founders_none')}</p>
      )}
      <ul className="space-y-3">
        {(founders.data ?? []).map((f) => (
          <li key={f.tenant_id} className="space-y-2 rounded border border-border p-3 text-sm">
            <p className="font-medium">{f.studio}</p>
            {f.monthly_agorot != null && (
              <p>{t('platform_billing.founders_now', { price: money(f.monthly_agorot), date: day(f.ends_on) })}</p>
            )}
            <p>{t('platform_billing.founders_next', { next: describe(t, money, f.chosen ? rowNext(f) : shownStep(f) ?? soft) })}</p>
            <p className="text-muted-foreground" role="status">{stateText(t, day, f)}</p>
            {open === f.tenant_id ? (
              <ChooseNext founder={f} soft={shownStep(f) ?? soft} onDone={() => setOpen(null)} />
            ) : (
              <Button type="button" size="sm" variant="outline" onClick={() => setOpen(f.tenant_id)}>
                {t('platform_billing.founders_choose')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

type T = ReturnType<typeof useTranslation>['t'];

function rowNext(f: FounderPriceRow): FounderNextPrice {
  return founderNextPrice({ agorot: f.next_agorot, months: f.next_months, ask: f.next_ask });
}

/** The step this founder saw before paying, if they did. */
function shownStep(f: FounderPriceRow): FounderNextPrice | null {
  return f.shown_agorot != null ? founderNextPrice({ agorot: f.shown_agorot, months: f.shown_months, ask: false }) : null;
}

function describe(t: T, money: (a: number) => string, p: FounderNextPrice): string {
  const next = founderNextPrice(p);
  if (next.agorot == null) return t('platform_billing.founders_normal', { normal: money(PLAN_PRICE_AGOROT.month) });
  return t(next.ask ? 'platform_billing.founders_step_ask' : 'platform_billing.founders_step', {
    price: money(next.agorot),
    count: Number(next.months),
    normal: money(PLAN_PRICE_AGOROT.month),
  });
}

function stateText(t: T, day: (d: string) => string, f: FounderPriceRow): string {
  const tellOn = day(addDaysToDay(f.ends_on, -JOINING_PRICE_REMINDER_DAYS));
  if (f.told) return t('platform_billing.founders_told');
  if (f.chosen) return t('platform_billing.founders_chosen', { date: tellOn });
  return t('platform_billing.founders_not_chosen', { date: tellOn });
}

type Choice = 'step' | 'keep' | 'normal' | 'other';

function ChooseNext({ founder, soft, onDone }: { founder: FounderPriceRow; soft: FounderNextPrice; onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const money = (agorot: number) => formatCurrency(agorot, 'ILS', i18n.language);
  // Never dearer than what the founder was told: the emailed price, else the step shown before paying.
  const told = founder.told ? rowNext(founder) : shownStep(founder);
  const current = Number(founder.monthly_agorot) || null;
  const months = Number(soft.months) || FOUNDER_SOFT_STEP_DEFAULT.months;
  const options: Record<Choice, FounderNextPrice | null> = {
    step: soft,
    keep: current ? { agorot: current, months, ask: true } : null,
    normal: { agorot: null, months: null, ask: false },
    other: null,
  };
  const [choice, setChoice] = useState<Choice>('step');
  const [price, setPrice] = useState(current ? String(minorToMajor(current)) : '');
  const [otherMonths, setOtherMonths] = useState(String(months));
  const kept = useKeptTyping({
    key: `founder-next-${founder.tenant_id}`,
    values: { choice, price, otherMonths },
    restore: (v) => {
      setChoice(v.choice);
      setPrice(v.price);
      setOtherMonths(v.otherMonths);
    },
  });
  const picked: FounderNextPrice | null =
    choice === 'other'
      ? Number(price) > 1 && Number(otherMonths) >= 1
        ? { agorot: majorToMinor(Number(price)), months: Math.round(Number(otherMonths)), ask: false }
        : null
      : options[choice];
  const tooHigh = choice === 'other' && picked?.agorot != null && picked.agorot >= PLAN_PRICE_AGOROT.month;
  const allowed = (p: FounderNextPrice | null) => p != null && founderPriceChangeAllowed(told, p);

  const save = useMutation({
    mutationFn: () => setFounderNextPrice(founder.tenant_id, founderNextPrice(picked as FounderNextPrice)),
    onSuccess: async (result) => {
      await qc.invalidateQueries({ queryKey: queryKeys.platformFounderPrices() });
      if (result === 'ok') {
        kept.done();
        onDone();
      }
    },
  });
  const ready = allowed(picked) && !tooHigh && !save.isPending;
  const radio = (value: Choice, label: string) => (
    <label key={value} className="flex items-start gap-2 rounded border border-border p-2">
      <input
        type="radio"
        name={`founder-next-${founder.tenant_id}`}
        value={value}
        checked={choice === value}
        disabled={value !== 'other' && !allowed(options[value])}
        onChange={() => setChoice(value)}
      />
      <span>{label}</span>
    </label>
  );

  return (
    <form
      className="space-y-2"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (ready) save.mutate();
      }}
    >
      <KeptTyping kept={kept} />
      <fieldset className="space-y-2">
        <legend className="font-medium">{t('platform_billing.founders_choose_for', { studio: founder.studio })}</legend>
        {founder.told ? (
          <p className="text-sm">{t('platform_billing.founders_only_lower')}</p>
        ) : told ? (
          <p className="text-sm">{t('platform_billing.founders_shown_limit')}</p>
        ) : null}
        {radio('step', t('platform_billing.founders_opt_step', { next: describe(t, money, soft) }))}
        {options.keep && radio('keep', t('platform_billing.founders_opt_keep', { price: money(current as number), count: months }))}
        {radio('normal', t('platform_billing.founders_opt_normal', { normal: money(PLAN_PRICE_AGOROT.month) }))}
        {radio('other', t('platform_billing.founders_opt_other'))}
        {choice === 'other' && (
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-sm" htmlFor={`founder-price-${founder.tenant_id}`}>
              {t('platform_billing.founders_price')}
              <input
                id={`founder-price-${founder.tenant_id}`}
                type="number"
                dir="ltr"
                min={0}
                className="mt-1 w-full border border-border rounded px-3 py-2"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
            <label className="block text-sm" htmlFor={`founder-months-${founder.tenant_id}`}>
              {t('platform_billing.founders_months')}
              <input
                id={`founder-months-${founder.tenant_id}`}
                type="number"
                dir="ltr"
                min={1}
                max={24}
                className="mt-1 w-full border border-border rounded px-3 py-2"
                value={otherMonths}
                onChange={(e) => setOtherMonths(e.target.value)}
              />
            </label>
          </div>
        )}
      </fieldset>
      {tooHigh && <p className="text-sm" role="status">{t('platform_billing.founders_too_high', { normal: money(PLAN_PRICE_AGOROT.month) })}</p>}
      {save.data === 'only_lower' && <p role="alert" className="text-sm text-destructive">{t(founder.told ? 'platform_billing.founders_only_lower' : 'platform_billing.founders_shown_limit')}</p>}
      {save.isError && <p role="alert" className="text-sm text-destructive">{friendlyError(save.error, t)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!ready} isLoading={save.isPending}>{t('platform_billing.founders_save')}</Button>
        <Button type="button" size="sm" variant="outline" onClick={onDone}>{t('common.cancel')}</Button>
      </div>
    </form>
  );
}

function SoftStepForm({ saved }: { saved: FounderNextPrice }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [price, setPrice] = useState(String(minorToMajor(saved.agorot ?? FOUNDER_SOFT_STEP_DEFAULT.agorot)));
  const [months, setMonths] = useState(String(saved.months ?? FOUNDER_SOFT_STEP_DEFAULT.months));
  const kept = useKeptTyping({
    key: 'founder-soft-step',
    values: { price, months },
    restore: (v) => {
      setPrice(v.price);
      setMonths(v.months);
    },
  });
  const agorot = majorToMinor(Number(price));
  const ready = Number(price) > 1 && agorot < PLAN_PRICE_AGOROT.month && Number(months) >= 1 && Number(months) <= 24;
  const save = useMutation({
    mutationFn: () => saveFounderStep({ agorot, months: Math.round(Number(months)) }),
    onSuccess: () => {
      kept.done();
      return qc.invalidateQueries({ queryKey: queryKeys.platformFounderStep() });
    },
  });
  return (
    <form
      className="space-y-2 rounded border border-border p-3"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (ready) save.mutate();
      }}
    >
      <KeptTyping kept={kept} />
      <p className="text-sm font-medium">{t('platform_billing.founders_soft_title')}</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-sm" htmlFor="founder-step-price">
          {t('platform_billing.founders_price')}
          <input id="founder-step-price" type="number" dir="ltr" min={0} className="mt-1 w-full border border-border rounded px-3 py-2" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label className="block text-sm" htmlFor="founder-step-months">
          {t('platform_billing.founders_months')}
          <input id="founder-step-months" type="number" dir="ltr" min={1} max={24} className="mt-1 w-full border border-border rounded px-3 py-2" value={months} onChange={(e) => setMonths(e.target.value)} />
        </label>
      </div>
      <p className="text-sm text-muted-foreground">
        {t('platform_billing.founders_soft_then', { normal: formatCurrency(PLAN_PRICE_AGOROT.month, 'ILS', i18n.language) })}
      </p>
      {save.isError && <p role="alert" className="text-sm text-destructive">{friendlyError(save.error, t)}</p>}
      <Button type="submit" size="sm" variant="outline" disabled={!ready || save.isPending} isLoading={save.isPending}>
        {t('platform_billing.founders_save')}
      </Button>
    </form>
  );
}
