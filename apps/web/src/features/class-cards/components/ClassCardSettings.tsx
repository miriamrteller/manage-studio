import { useId, useState } from 'react';
import { useEditedOver } from '@/hooks/useEditedOver';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { formatCurrency } from '@shared/format';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTenant } from '@/hooks/useTenant';
import queryClient from '@/lib/query-client';
import {
  defaultCoveredClasses,
  fetchClassCardSettings,
  fetchClassCardTypes,
  fetchStudioClasses,
  saveClassCardSettings,
  saveClassCardType,
  type ClassCardType,
  type ClassCardTypeInput,
  type StudioClass,
  formatEndDate,
} from '../service';
import { amountInputFromMinor, majorToMinor } from '@shared/money';
import { localeFor } from '@shared/format';
import { currencyOf } from '@shared/currency';

import { queryKeys } from '@/lib/queryKeys';
const KEY = queryKeys.classCards();

/**
 * Settings → Class cards. The studio admin switches class cards on (off to start with),
 * sets the late-cancel cutoff and the one-time extension, and makes the cards it sells.
 */
export function ClassCardSettings() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const tenantId = tenant?.id;

  const settings = useQuery({
    queryKey: [...KEY, 'settings', tenantId],
    enabled: Boolean(tenantId),
    queryFn: () => fetchClassCardSettings(tenantId!),
  });

  const { values: rules, edit, settle } = useEditedOver({
    cutoff: String(settings.data?.cancel_cutoff_hours ?? 12),
    extension: String(settings.data?.extension_months ?? 3),
  });
  const { cutoff, extension } = rules;
  const kept = useKeptTyping({
    key: 'class-card-rules',
    values: { cutoff, extension },
    restore: edit,
    ready: Boolean(settings.data),
  });

  const save = useMutation({
    mutationFn: (values: { enabled: boolean; cancel_cutoff_hours: number; extension_months: number }) =>
      saveClassCardSettings(tenantId!, values),
    onSuccess: async (_data, stored) => {
      // The switch saves too, with the rules as they were: what is typed in them is still to save.
      if (String(stored.cancel_cutoff_hours) === cutoff && String(stored.extension_months) === extension) kept.done();
      await queryClient.invalidateQueries({ queryKey: KEY });
      settle({ cutoff: String(stored.cancel_cutoff_hours), extension: String(stored.extension_months) });
    },
  });

  if (!tenant || !settings.data) return null;
  const on = settings.data.enabled;
  const cutoffNum = Number(cutoff);
  const extensionNum = Number(extension);
  const rulesValid =
    Number.isInteger(cutoffNum) && cutoffNum >= 0 && cutoffNum <= 168 &&
    Number.isInteger(extensionNum) && extensionNum >= 1 && extensionNum <= 24;

  return (
    <div className="space-y-8">
      <section className="space-y-2" aria-labelledby={`${id}-title`}>
        <h2 id={`${id}-title`} className="text-lg font-semibold text-foreground">
          {t('settings.class_cards.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('settings.class_cards.intro')}</p>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={on}
            disabled={save.isPending}
            onChange={(e) =>
              save.mutate({
                enabled: e.target.checked,
                cancel_cutoff_hours: settings.data.cancel_cutoff_hours,
                extension_months: settings.data.extension_months,
              })
            }
          />
          <span>{t('settings.class_cards.switch')}</span>
        </label>
        {!on && <p className="text-xs text-muted-foreground">{t('settings.class_cards.off_hint')}</p>}
      </section>

      {on && (
        <>
          <section className="space-y-3" aria-labelledby={`${id}-rules`}>
            <KeptTyping kept={kept} />
            <h3 id={`${id}-rules`} className="text-base font-semibold text-foreground">
              {t('settings.class_cards.rules_title')}
            </h3>
            <div className="space-y-1">
              <label htmlFor={`${id}-cutoff`} className="text-sm font-medium">
                {t('settings.class_cards.cutoff_label')}
              </label>
              <Input
                id={`${id}-cutoff`}
                type="number"
                inputMode="numeric"
                min={0}
                max={168}
                className="max-w-32"
                value={cutoff}
                onChange={(e) => edit({ cutoff: e.target.value })}
                aria-describedby={`${id}-cutoff-hint`}
              />
              <p id={`${id}-cutoff-hint`} className="text-xs text-muted-foreground">
                {t('settings.class_cards.cutoff_hint')}
              </p>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-ext`} className="text-sm font-medium">
                {t('settings.class_cards.extension_label')}
              </label>
              <Input
                id={`${id}-ext`}
                type="number"
                inputMode="numeric"
                min={1}
                max={24}
                className="max-w-32"
                value={extension}
                onChange={(e) => edit({ extension: e.target.value })}
                aria-describedby={`${id}-ext-hint`}
              />
              <p id={`${id}-ext-hint`} className="text-xs text-muted-foreground">
                {t('settings.class_cards.extension_hint')}
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!rulesValid}
              isLoading={save.isPending}
              onClick={() =>
                save.mutate({ enabled: true, cancel_cutoff_hours: cutoffNum, extension_months: extensionNum })
              }
            >
              {t('settings.class_cards.save')}
            </Button>
          </section>

          <CardTypes tenantId={tenant.id} currency={currencyOf(tenant.currency)} />
        </>
      )}

      {save.isError && (
        <p role="alert" aria-live="polite" className="text-sm text-destructive">
          {t('settings.class_cards.error')}
        </p>
      )}
    </div>
  );
}

function CardTypes({ tenantId, currency }: { tenantId: string; currency: string }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const locale = localeFor(i18n.language);
  type Opened = ClassCardType | 'new5' | 'new10';
  const [editing, setEditing] = useState<Opened | null>(null);
  /** Every form opened and not finished: opening another card hides this one, it never drops it. */
  const [opened, setOpened] = useState<Opened[]>([]);
  const keyOf = (o: Opened) => (typeof o === 'string' ? o : o.id);
  const open = (o: Opened) => {
    setOpened((all) => (all.some((x) => keyOf(x) === keyOf(o)) ? all : [...all, o]));
    setEditing(o);
  };

  const types = useQuery({ queryKey: [...KEY, 'types', tenantId], queryFn: () => fetchClassCardTypes(tenantId) });
  const classes = useQuery({ queryKey: [...KEY, 'classes', tenantId], queryFn: () => fetchStudioClasses(tenantId) });

  if (!types.data || !classes.data) return null;

  const describe = (c: ClassCardType) =>
    [
      t('settings.class_cards.classes_count', { count: c.class_count }),
      formatCurrency(c.price_minor, c.currency, locale),
      c.ends_on
        ? t('settings.class_cards.valid_until', { date: formatEndDate(c.ends_on, locale) })
        : c.valid_months == null
          ? t('settings.class_cards.never_expires')
          : t('settings.class_cards.valid_months', { count: c.valid_months }),
      c.shareable ? t('settings.class_cards.shared') : t('settings.class_cards.personal'),
      ...(c.is_active ? [] : [t('settings.class_cards.not_on_sale')]),
    ].join(' · ');

  return (
    <section className="space-y-3" aria-labelledby={`${id}-cards`}>
      <h3 id={`${id}-cards`} className="text-base font-semibold text-foreground">
        {t('settings.class_cards.cards_title')}
      </h3>
      {types.data.length === 0 && editing == null && (
        <p className="text-sm text-muted-foreground">{t('settings.class_cards.no_cards')}</p>
      )}
      <ul className="space-y-2">
        {types.data.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
            <div>
              <p className="text-sm font-medium">{c.name}</p>
              <p className="text-xs text-muted-foreground">{describe(c)}</p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => open(c)}>
              {t('settings.class_cards.edit')}
            </Button>
          </li>
        ))}
      </ul>

      {editing == null && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => open('new10')}>
            {t('settings.class_cards.add', { count: 10 })}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => open('new5')}>
            {t('settings.class_cards.add', { count: 5 })}
          </Button>
        </div>
      )}
      {opened.map((o) => (
        <div key={keyOf(o)} hidden={editing == null || keyOf(editing) !== keyOf(o)}>
          <CardTypeForm
            tenantId={tenantId}
            currency={currency}
            classes={classes.data}
            existing={typeof o === 'string' ? null : o}
            startCount={o === 'new5' ? 5 : 10}
            onDone={() => {
              setOpened((all) => all.filter((x) => keyOf(x) !== keyOf(o)));
              setEditing(null);
            }}
          />
        </div>
      ))}
    </section>
  );
}

function CardTypeForm({
  tenantId,
  currency,
  classes,
  existing,
  startCount,
  onDone,
}: {
  tenantId: string;
  currency: string;
  classes: StudioClass[];
  existing: ClassCardType | null;
  startCount: number;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [count, setCount] = useState(String(existing?.class_count ?? startCount));
  const [name, setName] = useState(existing?.name ?? '');
  const [nameTouched, setNameTouched] = useState(Boolean(existing));
  const [price, setPrice] = useState(amountInputFromMinor(existing?.price_minor, { allowZero: true }));
  const [neverExpires, setNeverExpires] = useState(existing ? existing.valid_months == null : false);
  const [months, setMonths] = useState(String(existing?.valid_months ?? 3));
  const [useEndDate, setUseEndDate] = useState(Boolean(existing?.ends_on));
  const [endsOn, setEndsOn] = useState(existing?.ends_on ?? '');
  const [shareable, setShareable] = useState(existing?.shareable ?? false);
  const [onSale, setOnSale] = useState(existing?.is_active ?? true);
  const [covered, setCovered] = useState<string[]>(existing?.offering_ids ?? defaultCoveredClasses(classes));

  const kept = useKeptTyping({
    key: `class-card:${existing?.id ?? `new${startCount}`}`,
    values: { count, name, nameTouched, price, neverExpires, months, useEndDate, endsOn, shareable, onSale, covered },
    restore: (v) => {
      setCount(v.count);
      setName(v.name);
      setNameTouched(v.nameTouched);
      setPrice(v.price);
      setNeverExpires(v.neverExpires);
      setMonths(v.months);
      setUseEndDate(v.useEndDate);
      setEndsOn(v.endsOn);
      setShareable(v.shareable);
      setOnSale(v.onSale);
      setCovered(v.covered);
    },
  });

  const countNum = Number(count);
  const shownName = nameTouched ? name : t('settings.class_cards.default_name', { count: countNum || startCount });
  const priceMinor = majorToMinor(Number(price));
  const monthsNum = Number(months);
  const valid =
    shownName.trim().length > 0 &&
    Number.isInteger(countNum) && countNum >= 1 && countNum <= 500 &&
    price.trim() !== '' && Number.isFinite(priceMinor) && priceMinor >= 0 &&
    (useEndDate
      ? /^\d{4}-\d{2}-\d{2}$/.test(endsOn)
      : neverExpires || (Number.isInteger(monthsNum) && monthsNum >= 1 && monthsNum <= 60)) &&
    covered.length > 0;

  const save = useMutation({
    mutationFn: (input: ClassCardTypeInput) => saveClassCardType(tenantId, currency, input, existing?.id),
    onSuccess: async () => {
      kept.done();
      await queryClient.invalidateQueries({ queryKey: KEY });
      onDone();
    },
  });

  const submit = () =>
    save.mutate({
      name: shownName.trim(),
      class_count: countNum,
      price_minor: priceMinor,
      valid_months: useEndDate ? (existing?.valid_months ?? null) : neverExpires ? null : monthsNum,
      ends_on: useEndDate ? endsOn : null,
      shareable,
      is_active: onSale,
      offering_ids: covered,
    });

  return (
    <form
      className="space-y-3 rounded-md border p-3"
      aria-label={existing ? t('settings.class_cards.edit') : t('settings.class_cards.new_card')}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) submit();
      }}
    >
      <KeptTyping kept={kept} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={`${id}-count`} className="text-sm font-medium">
            {t('settings.class_cards.count_label')}
          </label>
          <Input id={`${id}-count`} type="number" inputMode="numeric" min={1} max={500} value={count}
            onChange={(e) => setCount(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-price`} className="text-sm font-medium">
            {t('settings.class_cards.price_label', { currency })}
          </label>
          <Input id={`${id}-price`} type="number" inputMode="decimal" min={0} step="0.01" value={price}
            onChange={(e) => setPrice(e.target.value)} />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <label htmlFor={`${id}-name`} className="text-sm font-medium">
            {t('settings.class_cards.name_label')}
          </label>
          <Input id={`${id}-name`} value={shownName} maxLength={120}
            onChange={(e) => {
              setNameTouched(true);
              setName(e.target.value);
            }} />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-months`} className="text-sm font-medium">
            {t('settings.class_cards.months_label')}
          </label>
          <Input id={`${id}-months`} type="number" inputMode="numeric" min={1} max={60} value={months}
            disabled={neverExpires || useEndDate} onChange={(e) => setMonths(e.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={neverExpires} disabled={useEndDate}
              onChange={(e) => setNeverExpires(e.target.checked)} />
            <span>{t('settings.class_cards.never_expires')}</span>
          </label>
        </div>
        <div className="space-y-1">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={useEndDate} onChange={(e) => setUseEndDate(e.target.checked)}
              aria-describedby={`${id}-ends-hint`} />
            <span>{t('settings.class_cards.end_date_toggle')}</span>
          </label>
          {useEndDate && (
            <>
              <label htmlFor={`${id}-ends`} className="sr-only">{t('settings.class_cards.end_date_label')}</label>
              <Input id={`${id}-ends`} type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
            </>
          )}
          <p id={`${id}-ends-hint`} className="text-xs text-muted-foreground">
            {t('settings.class_cards.end_date_hint')}
          </p>
        </div>
      </div>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={shareable} onChange={(e) => setShareable(e.target.checked)} />
        <span>{t('settings.class_cards.shareable_label')}</span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={onSale} onChange={(e) => setOnSale(e.target.checked)} />
        <span>{t('settings.class_cards.on_sale_label')}</span>
      </label>

      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">{t('settings.class_cards.covers_label')}</legend>
        {classes.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('settings.class_cards.no_classes')}</p>
        ) : (
          classes.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={covered.includes(c.id)}
                onChange={(e) =>
                  setCovered((prev) => (e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id)))
                }
              />
              <span>{c.name}</span>
            </label>
          ))
        )}
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={!valid} isLoading={save.isPending}>
          {t('settings.class_cards.save_card')}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          {t('settings.class_cards.cancel')}
        </Button>
      </div>
      {save.isError && (
        <p role="alert" aria-live="polite" className="text-sm text-destructive">
          {t('settings.class_cards.error')}
        </p>
      )}
    </form>
  );
}
