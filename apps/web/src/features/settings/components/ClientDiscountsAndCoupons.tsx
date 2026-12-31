import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { formatCurrency } from '@shared/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { KeptTyping } from '@/components/shared/KeptTyping';
import {
  couponToRow,
  DEFAULT_COUPON_INPUT,
  type CouponAppliesTo,
  type CouponField,
  type CouponInput,
  type CouponKind,
  type DiscountUnit,
} from '../lib/classDiscounts';
import { currencyOf } from '@shared/currency';
import { couponIsFree } from '@shared/freeCoupon';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { cn } from '@/lib/utils';

import { queryKeys } from '@/lib/queryKeys';
interface ClientDiscountListRow {
  id: string;
  email: string;
  unit: DiscountUnit;
  value: number;
  note: string | null;
}

interface CouponListRow {
  id: string;
  code: string;
  unit: DiscountUnit;
  value: number;
  applies_to: CouponAppliesTo;
  valid_until: string | null;
  max_uses: number | null;
  only_email: string | null;
  active: boolean;
  note: string | null;
}

const UNIQUE_VIOLATION = '23505';

function useAmountText() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const currency = currencyOf(tenant?.currency);
  return (unit: DiscountUnit, value: number) =>
    unit === 'percent'
      ? t('settings.class_discounts.percent_off', { value })
      : t('settings.class_discounts.amount_off', { amount: formatCurrency(value, currency, i18n.language) });
}

function UnitSelect({
  value,
  onChange,
  labelledBy,
}: {
  value: DiscountUnit;
  onChange: (unit: DiscountUnit) => void;
  labelledBy: string;
}) {
  const { t } = useTranslation();
  const tenant = useTenant();
  return (
    <select
      aria-labelledby={labelledBy}
      className="h-9 rounded-md border border-input bg-background px-2 text-sm"
      value={value}
      onChange={(e) => onChange(e.target.value as DiscountUnit)}
    >
      <option value="percent">{t('settings.class_discounts.unit_percent')}</option>
      <option value="amount">{t('settings.class_discounts.unit_amount', { currency: currencyOf(tenant?.currency) })}</option>
    </select>
  );
}

/**
 * Discounts for particular clients, listed by client name (linked to their page). They are given
 * only from the client (their page, or ticked rows): the owner removed the email box here
 * (2 Dec 2026). Matched on the child's or a parent's email at enrolment. */
export function ClientDiscountsSection() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const id = useId();
  const amountText = useAmountText();
  const key = queryKeys.classDiscountClients(tenant?.id);

  const list = useQuery({
    queryKey: key,
    enabled: Boolean(tenant?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('class_discount_clients')
        .select('id, email, unit, value, note')
        .eq('tenant_id', tenant!.id)
        .order('email');
      if (error) throw error;
      return (data ?? []) as ClientDiscountListRow[];
    },
  });

  // Who each email belongs to: the people in OpalSwift with that email (a parent's email names
  // the parent's family's children too, through the client's own page).
  const emails = (list.data ?? []).map((row) => row.email);
  const owners = useQuery({
    queryKey: queryKeys.classDiscountClientNames(tenant?.id, emails.join(',')),
    enabled: Boolean(tenant?.id) && emails.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('people')
        .select('id, name, email')
        .eq('tenant_id', tenant!.id)
        .or(emails.slice(0, 200).map((email) => `email.ilike."${email.replace(/"/g, '')}"`).join(','));
      if (error) throw error;
      const byEmail = new Map<string, Array<{ id: string; name: string }>>();
      for (const person of (data ?? []) as Array<{ id: string; name: string; email: string | null }>) {
        const k = person.email?.trim().toLowerCase();
        if (!k) continue;
        byEmail.set(k, [...(byEmail.get(k) ?? []), { id: person.id, name: person.name }]);
      }
      return byEmail;
    },
  });

  const remove = useMutation({
    mutationFn: async (rowId: string) => {
      const { error } = await supabase.from('class_discount_clients').delete().eq('id', rowId);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  if (!tenant) return null;

  const rows = list.data ?? [];
  return (
    <section className="space-y-3 rounded-lg border border-gray-200 p-4" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="text-base font-semibold">
        {t('settings.class_discounts.clients_title')}
      </h3>
      <p className="text-xs text-muted-foreground">{t('settings.class_discounts.clients_hint')}</p>
      <p className="text-sm">
        {t('client_actions.discount.settings_how')}{' '}
        <Link className="underline" to="/admin/people">
          {t('client_actions.discount.settings_go')}
        </Link>
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('settings.class_discounts.clients_empty')}</p>
      ) : (
        <ul className="divide-y text-sm">
          {rows.map((row) => {
            const people = owners.data?.get(row.email) ?? [];
            return (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {people.length > 0 ? (
                    people.map((person, i) => (
                      <span key={person.id}>
                        {i > 0 && ', '}
                        <Link className="underline" to={personPagePath(person.id)}>
                          {person.name}
                        </Link>
                      </span>
                    ))
                  ) : (
                    <span dir="ltr">{row.email}</span>
                  )}{' '}
                  · {amountText(row.unit, row.value)}
                  {row.note && <span className="text-muted-foreground"> · {row.note}</span>}
                </span>
                <Button size="sm" variant="ghost" onClick={() => remove.mutate(row.id)}>
                  {t('settings.class_discounts.remove')}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {(remove.error || list.error) && (
        <p role="alert" className="text-xs text-error">
          {t('settings.class_discounts.error')}
        </p>
      )}
    </section>
  );
}

/** What a coupon takes off, all three in view: percent, amount or free. */
function KindButtons({ value, onChange, labelledBy }: { value: CouponKind; onChange: (kind: CouponKind) => void; labelledBy: string }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const currency = currencyOf(tenant?.currency);
  return (
    <div role="group" aria-labelledby={labelledBy} className="flex flex-wrap gap-1.5">
      {(['percent', 'amount', 'free'] as const).map((kind) => (
        <button
          key={kind}
          type="button"
          aria-pressed={value === kind}
          onClick={() => onChange(kind)}
          className={cn(
            'min-h-9 rounded-md border px-3 text-sm font-medium',
            value === kind ? 'border-primary bg-primary text-on-primary' : 'border-input bg-background',
          )}
        >
          {t(`settings.class_discounts.unit_${kind}`, { currency })}
        </button>
      ))}
    </div>
  );
}

/** Coupon codes parents type at checkout; prefilled as 10% off every payment. */
export function CouponsSection() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const id = useId();
  const amountText = useAmountText();
  // Free codes and codes for one email (owner, 29 Dec 2026).
  const bookingMore = useIsReleased()('booking_more');
  const [form, setForm] = useState<CouponInput>(DEFAULT_COUPON_INPUT);
  const [invalid, setInvalid] = useState<CouponField[]>([]);
  const [duplicate, setDuplicate] = useState(false);
  const key = ['class-discount-coupons', tenant?.id];
  const kept = useKeptTyping({ key: 'new-coupon', values: form, restore: setForm });

  const list = useQuery({
    queryKey: key,
    enabled: Boolean(tenant?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('class_discount_coupons')
        .select('id, code, unit, value, applies_to, valid_until, max_uses, only_email, active, note')
        .eq('tenant_id', tenant!.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as CouponListRow[];
    },
  });

  const add = useMutation({
    mutationFn: async (row: ReturnType<typeof couponToRow> & { ok: true }) => {
      const { error } = await supabase.from('class_discount_coupons').insert({ tenant_id: tenant!.id, ...row.row });
      if (error) throw error;
    },
    onSuccess: async () => {
      kept.done();
      setForm(DEFAULT_COUPON_INPUT);
      await queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (error: { code?: string }) => setDuplicate(error?.code === UNIQUE_VIOLATION),
  });

  const toggle = useMutation({
    mutationFn: async (row: CouponListRow) => {
      const { error } = await supabase
        .from('class_discount_coupons')
        .update({ active: !row.active, updated_at: new Date().toISOString() })
        .eq('id', row.id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  if (!tenant) return null;

  const set = <K extends keyof CouponInput>(k: K, v: CouponInput[K]) => {
    setInvalid([]);
    setDuplicate(false);
    setForm((f) => ({ ...f, [k]: v }));
  };

  const onAdd = (event: FormEvent) => {
    event.preventDefault();
    const result = couponToRow(form);
    if (!result.ok) {
      setInvalid(result.invalid);
      return;
    }
    add.mutate(result);
  };

  const rows = list.data ?? [];
  const free = form.unit === 'free';
  const usesField = (
    <div className="space-y-1">
      <label htmlFor={`${id}-uses`} className="block text-sm font-medium">
        {t('settings.class_discounts.coupon_max_uses')}
      </label>
      <Input
        id={`${id}-uses`}
        type="number"
        min={1}
        className="w-24"
        value={form.max_uses}
        aria-invalid={invalid.includes('max_uses') || undefined}
        onChange={(e) => set('max_uses', e.target.value)}
      />
    </div>
  );
  return (
    <section className="space-y-3 rounded-lg border border-gray-200 p-4" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="text-base font-semibold">
        {t('settings.class_discounts.coupons_title')}
      </h3>
      <p className="text-xs text-muted-foreground">{t('settings.class_discounts.coupons_hint')}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('settings.class_discounts.coupons_empty')}</p>
      ) : (
        <ul className="divide-y text-sm">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className={row.active ? '' : 'text-muted-foreground line-through'}>
                <span dir="ltr" className="font-mono font-medium">
                  {row.code}
                </span>{' '}
                {couponIsFree(row) ? (
                  <>· {t('settings.class_discounts.unit_free')}</>
                ) : (
                  <>
                    · {amountText(row.unit, row.value)} · {t(`settings.class_discounts.coupon_${row.applies_to}`)}
                  </>
                )}
                {row.only_email && (
                  <>
                    {' '}
                    · <bdi dir="ltr" className="[overflow-wrap:anywhere]">{row.only_email}</bdi>
                  </>
                )}
                {row.valid_until && <> · {t('settings.class_discounts.coupon_until', { date: row.valid_until })}</>}
                {row.max_uses != null && <> · {t('settings.class_discounts.coupon_uses', { count: row.max_uses })}</>}
              </span>
              <Button size="sm" variant="ghost" onClick={() => toggle.mutate(row)}>
                {row.active ? t('settings.class_discounts.coupon_turn_off') : t('settings.class_discounts.coupon_turn_on')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form className="space-y-3" noValidate onSubmit={onAdd}>
        <KeptTyping kept={kept} />
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label htmlFor={`${id}-code`} className="block text-sm font-medium">
              {t('settings.class_discounts.coupon_code')}
            </label>
            <Input
              id={`${id}-code`}
              dir="ltr"
              className="w-40 uppercase"
              autoComplete="off"
              value={form.code}
              aria-invalid={invalid.includes('code') || duplicate || undefined}
              onChange={(e) => set('code', e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <span id={`${id}-unit`} className="block text-sm font-medium">
              {t('settings.class_discounts.unit_label')}
            </span>
            {bookingMore ? (
              <KindButtons value={form.unit} onChange={(u) => set('unit', u)} labelledBy={`${id}-unit`} />
            ) : (
              <UnitSelect value={form.unit === 'free' ? 'percent' : form.unit} onChange={(u) => set('unit', u)} labelledBy={`${id}-unit`} />
            )}
          </div>
          {!free && <div className="space-y-1">
            <label htmlFor={`${id}-value`} className="block text-sm font-medium">
              {t('settings.class_discounts.value')}
            </label>
            <Input
              id={`${id}-value`}
              type="number"
              className="w-24"
              inputMode={form.unit === 'amount' ? 'decimal' : 'numeric'}
              value={form.value}
              aria-invalid={invalid.includes('value') || undefined}
              onChange={(e) => set('value', e.target.value)}
            />
          </div>}
        </div>
        {free && <p className="text-sm text-muted-foreground">{t('settings.class_discounts.free_hint')}</p>}
        {bookingMore && (
          <div className="flex flex-wrap items-start gap-3">
            <div className="space-y-1">
              <label htmlFor={`${id}-email`} className="block text-sm font-medium">
                {t('settings.class_discounts.coupon_only_email')}
              </label>
              <Input
                id={`${id}-email`}
                type="email"
                dir="ltr"
                className="w-64 max-w-full"
                autoComplete="off"
                value={form.only_email}
                aria-invalid={invalid.includes('only_email') || undefined}
                aria-describedby={`${id}-email-hint`}
                onChange={(e) => set('only_email', e.target.value)}
              />
              <p id={`${id}-email-hint`} className="text-xs text-muted-foreground">
                {t('settings.class_discounts.coupon_only_email_hint')}
              </p>
            </div>
            {usesField}
          </div>
        )}
        {!free && <fieldset className="space-y-1">
          <legend className="text-sm font-medium">{t('settings.class_discounts.coupon_applies')}</legend>
          {(['every_month', 'first_payment'] as const).map((value) => (
            <label key={value} className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-applies`}
                className="mt-1"
                checked={form.applies_to === value}
                onChange={() => set('applies_to', value)}
              />
              <span>{t(`settings.class_discounts.coupon_${value}`)}</span>
            </label>
          ))}
        </fieldset>}
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">{t(bookingMore ? 'settings.class_discounts.coupon_more_date' : 'settings.class_discounts.coupon_more')}</summary>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label htmlFor={`${id}-until`} className="block text-sm font-medium">
                {t('settings.class_discounts.coupon_valid_until')}
              </label>
              <Input
                id={`${id}-until`}
                type="date"
                value={form.valid_until}
                onChange={(e) => set('valid_until', e.target.value)}
              />
            </div>
            {!bookingMore && usesField}
            <div className="space-y-1">
              <label htmlFor={`${id}-note`} className="block text-sm font-medium">
                {t('settings.class_discounts.note')}
              </label>
              <Input id={`${id}-note`} value={form.note} onChange={(e) => set('note', e.target.value)} />
            </div>
          </div>
        </details>
        <Button type="submit" size="sm" variant="outline" isLoading={add.isPending}>
          {t('settings.class_discounts.coupons_add')}
        </Button>
      </form>
      <p className="text-xs text-muted-foreground">{t('settings.class_discounts.coupons_on_top')}</p>
      <p aria-live="polite" className="text-xs text-error">
        {invalid.includes('code')
          ? t('settings.class_discounts.invalid_code')
          : invalid.includes('value')
            ? t(`settings.class_discounts.invalid_${form.unit}`)
            : invalid.includes('max_uses')
              ? t('settings.class_discounts.invalid_uses')
              : invalid.includes('only_email')
                ? t('settings.class_discounts.invalid_email')
              : duplicate
                ? t('settings.class_discounts.duplicate_code')
                : add.error || toggle.error || list.error
                  ? t('settings.class_discounts.error')
                  : ''}
      </p>
    </section>
  );
}
