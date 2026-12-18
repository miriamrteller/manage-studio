import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { formatCurrency } from '@shared/format';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { OWED_QUERY_KEY } from '@/features/finance-admin/hooks/useOwed';
import { useTenant } from '@/hooks/useTenant';
import { textToValue, valueToText, type DiscountUnit } from '@/features/settings/lib/classDiscounts';
import {
  applyClientDiscountNow,
  fetchClientDiscounts,
  fetchOwnMonthlyPrices,
  removeClientDiscounts,
  saveClientDiscounts,
  setOwnMonthlyPrice,
  uniqueEmails,
  type ClientDiscountRow,
  type ClientTarget,
} from './clientActionsService';
import { currencyOf } from '@shared/currency';

/**
 * Give one client, or every ticked client, a special price (owner, 2 Dec 2026: from the client,
 * never by typing their email into Settings). The discount is kept on the family's email, so it
 * covers every child of the family; prefilled with the one already on file, else 10% off.
 */
export function ClientDiscountDialog({ clients, onClose }: { clients: ClientTarget[]; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const id = useId();
  const currency = currencyOf(tenant?.currency);
  const emails = uniqueEmails(clients);
  const withoutEmail = clients.filter((c) => !c.email?.trim());
  const [existing, setExisting] = useState<ClientDiscountRow[] | null>(null);
  // 'fixed' = their own price a month (owner, 17 Dec 2026), for the classes they're in now.
  const [unit, setUnit] = useState<DiscountUnit | 'fixed'>('percent');
  const ownReleased = useIsReleased()('own_price');
  const personIds = clients.map((c) => c.personId).filter((pid): pid is string => !!pid);
  const [ownOnFile, setOwnOnFile] = useState<Array<{ person_id: string; own_monthly_minor: number; own_price_note: string | null }>>([]);
  const [valueText, setValueText] = useState('10');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [invalid, setInvalid] = useState(false);
  // Also on the classes they are in now (owner, 16 Dec 2026): ticked for the studio, can untick.
  const nowReleased = useIsReleased()('special_price_now');
  const [applyNow, setApplyNow] = useState(true);

  useEffect(() => {
    if (!tenant?.id) return;
    let cancelled = false;
    fetchClientDiscounts(tenant.id, emails).then(
      (rows) => {
        if (cancelled) return;
        setExisting(rows);
        // Prefill with what is on file (the first one when several differ).
        const first = rows[0];
        if (first) {
          setUnit(first.unit);
          setValueText(valueToText(first.unit, first.value));
          setNote(first.note ?? '');
        }
      },
      () => !cancelled && setExisting([]),
    );
    if (ownReleased && personIds.length > 0) {
      fetchOwnMonthlyPrices(tenant.id, personIds).then(
        (rows) => {
          if (cancelled || rows.length === 0) return;
          setOwnOnFile(rows);
          // An own price on file is what they pay: start from it.
          setUnit('fixed');
          setValueText(valueToText('amount', rows[0].own_monthly_minor));
          setNote(rows[0].own_price_note ?? '');
        },
        () => undefined,
      );
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the clients are fixed for the dialog's life
  }, [tenant?.id]);

  const showForm = (emails.length > 0 || (unit === 'fixed' && personIds.length > 0)) && !message?.ok;

  const amountText = (row: Pick<ClientDiscountRow, 'unit' | 'value'>) =>
    row.unit === 'percent'
      ? t('settings.class_discounts.percent_off', { value: row.value })
      : t('settings.class_discounts.amount_off', { amount: formatCurrency(row.value, currency, i18n.language) });

  const done = async (text: string, changedEmails: string[]) => {
    let changed = 0;
    if (nowReleased && applyNow) {
      try {
        changed = await applyClientDiscountNow(changedEmails);
      } catch {
        setMessage({ ok: false, text: t('client_actions.discount.now_failed') });
        return;
      }
    }
    setMessage({ ok: true, text: changed > 0 ? `${text} ${t('client_actions.discount.now_done', { count: changed })}` : text });
    await queryClient.invalidateQueries({ queryKey: ['class-discount-clients', tenant?.id] });
    if (changed > 0) {
      await queryClient.invalidateQueries({ queryKey: [OWED_QUERY_KEY] });
      await queryClient.invalidateQueries({ queryKey: ['student-detail-enrolments'] });
    }
  };

  const refreshClasses = async () => {
    await queryClient.invalidateQueries({ queryKey: [OWED_QUERY_KEY] });
    await queryClient.invalidateQueries({ queryKey: ['student-detail-enrolments'] });
    await queryClient.invalidateQueries({ queryKey: ['class-discount-clients', tenant?.id] });
  };

  const saveOwn = async (monthlyMinor: number | null) => {
    setBusy(true);
    setMessage(null);
    try {
      const changed = await setOwnMonthlyPrice(personIds, monthlyMinor, note.trim() || null);
      setMessage({
        ok: true,
        text: monthlyMinor === null ? t('client_actions.discount.own_removed', { count: changed }) : t('client_actions.discount.own_saved', { count: changed }),
      });
      await refreshClasses();
    } catch {
      setMessage({ ok: false, text: t('settings.class_discounts.error') });
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (unit === 'fixed') {
      const monthly = textToValue('amount', valueText);
      if (monthly === null || personIds.length === 0) {
        setInvalid(true);
        return;
      }
      await saveOwn(monthly);
      return;
    }
    if (!tenant?.id || emails.length === 0) return;
    const value = textToValue(unit, valueText);
    if (value === null) {
      setInvalid(true);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await saveClientDiscounts(tenant.id, emails, { unit, value, note: note.trim() || null });
      await done(t('client_actions.discount.saved', { count: emails.length }), emails);
    } catch {
      setMessage({ ok: false, text: t('settings.class_discounts.error') });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!tenant?.id || !existing?.length) return;
    setBusy(true);
    setMessage(null);
    try {
      await removeClientDiscounts(tenant.id, existing.map((row) => row.email));
      await done(t('client_actions.discount.removed', { count: existing.length }), existing.map((row) => row.email));
    } catch {
      setMessage({ ok: false, text: t('settings.class_discounts.error') });
    } finally {
      setBusy(false);
    }
  };

  const names = clients.map((c) => c.name).join(', ');

  return (
    <Modal isOpen title={t('client_actions.discount.title')} onClose={onClose} size="lg">
      <div className="space-y-4">
        <p className="text-sm">
          <span className="font-medium">{t('client_actions.discount.for')}</span> {names}
        </p>
        <p className="text-xs text-muted-foreground">
          {t(nowReleased ? 'client_actions.discount.hint_now' : 'client_actions.discount.hint')}
        </p>
        {ownOnFile.length > 0 && (
          <p className="text-sm">
            {t('client_actions.discount.own_has', {
              amount: formatCurrency(ownOnFile[0].own_monthly_minor, currency, i18n.language),
            })}
          </p>
        )}
        {existing && existing.length > 0 && (
          <ul className="text-sm" aria-label={t('client_actions.discount.on_file')}>
            {existing.map((row) => (
              <li key={row.id}>
                {t('client_actions.discount.has', { email: row.email, amount: amountText(row) })}
              </li>
            ))}
          </ul>
        )}
        {withoutEmail.length > 0 && (
          <p role="status" className="text-sm text-amber-800">
            {t('client_actions.discount.no_email', { names: withoutEmail.map((c) => c.name).join(', ') })}
          </p>
        )}
        {showForm && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label htmlFor={`${id}-unit`} className="block text-sm font-medium">
                {t('settings.class_discounts.unit_label')}
              </label>
              <select
                id={`${id}-unit`}
                className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                value={unit}
                onChange={(e) => {
                  setUnit(e.target.value as DiscountUnit | 'fixed');
                  setInvalid(false);
                }}
              >
                <option value="percent">{t('settings.class_discounts.unit_percent')}</option>
                <option value="amount">{t('settings.class_discounts.unit_amount', { currency })}</option>
                {ownReleased && personIds.length > 0 && (
                  <option value="fixed">{t('client_actions.discount.unit_fixed', { currency })}</option>
                )}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-value`} className="block text-sm font-medium">
                {t('settings.class_discounts.value')}
              </label>
              <Input
                id={`${id}-value`}
                type="number"
                className="w-24"
                inputMode={unit === 'percent' ? 'numeric' : 'decimal'}
                value={valueText}
                aria-invalid={invalid || undefined}
                onChange={(e) => {
                  setValueText(e.target.value);
                  setInvalid(false);
                }}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-note`} className="block text-sm font-medium">
                {t('settings.class_discounts.note')}
              </label>
              <Input id={`${id}-note`} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
        )}
        {unit === 'fixed' && showForm && (
          <p className="text-xs text-muted-foreground">{t('client_actions.discount.fixed_hint')}</p>
        )}
        {nowReleased && unit !== 'fixed' && emails.length > 0 && !message?.ok && (
          <label className="flex items-start gap-2 text-sm">
            <Checkbox className="mt-1" checked={applyNow} onCheckedChange={setApplyNow} />
            <span>
              {t('client_actions.discount.now_label')}
              <span className="block text-xs text-muted-foreground">{t('client_actions.discount.now_hint')}</span>
            </span>
          </label>
        )}
        {invalid && (
          <p role="alert" className="text-xs text-destructive">
            {t(unit === 'fixed' ? 'settings.class_discounts.invalid_amount' : `settings.class_discounts.invalid_${unit}`)}
          </p>
        )}
        {message && (
          <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-sm text-green-800' : 'text-sm text-destructive'}>
            {message.text}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {unit !== 'fixed' && existing && existing.length > 0 && !message?.ok && (
            <Button variant="ghost" disabled={busy} onClick={remove}>
              {t('client_actions.discount.remove')}
            </Button>
          )}
          {unit === 'fixed' && ownOnFile.length > 0 && !message?.ok && (
            <Button variant="ghost" disabled={busy} onClick={() => void saveOwn(null)}>
              {t('client_actions.discount.own_remove')}
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            {message?.ok ? t('common.close') : t('common.cancel')}
          </Button>
          {showForm && (
            <Button variant="primary" isLoading={busy} disabled={busy} onClick={save}>
              {t('client_actions.discount.save')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
