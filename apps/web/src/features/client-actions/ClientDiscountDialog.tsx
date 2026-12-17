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
  removeClientDiscounts,
  saveClientDiscounts,
  uniqueEmails,
  type ClientDiscountRow,
  type ClientTarget,
} from './clientActionsService';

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
  const currency = tenant?.currency || 'ILS';
  const emails = uniqueEmails(clients);
  const withoutEmail = clients.filter((c) => !c.email?.trim());
  const [existing, setExisting] = useState<ClientDiscountRow[] | null>(null);
  const [unit, setUnit] = useState<DiscountUnit>('percent');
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
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the clients are fixed for the dialog's life
  }, [tenant?.id]);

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

  const save = async () => {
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
        {emails.length > 0 && !message?.ok && (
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
                  setUnit(e.target.value as DiscountUnit);
                  setInvalid(false);
                }}
              >
                <option value="percent">{t('settings.class_discounts.unit_percent')}</option>
                <option value="amount">{t('settings.class_discounts.unit_amount', { currency })}</option>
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
                inputMode={unit === 'amount' ? 'decimal' : 'numeric'}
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
        {nowReleased && emails.length > 0 && !message?.ok && (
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
            {t(`settings.class_discounts.invalid_${unit}`)}
          </p>
        )}
        {message && (
          <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-sm text-green-800' : 'text-sm text-destructive'}>
            {message.text}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {existing && existing.length > 0 && !message?.ok && (
            <Button variant="ghost" disabled={busy} onClick={remove}>
              {t('client_actions.discount.remove')}
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            {message?.ok ? t('common.close') : t('common.cancel')}
          </Button>
          {emails.length > 0 && !message?.ok && (
            <Button variant="primary" isLoading={busy} disabled={busy} onClick={save}>
              {t('client_actions.discount.save')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
