import { useRef, useEffect, useId, useState } from 'react';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useHasClassEnrolments } from '@/hooks/useHasClassEnrolments';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { formatCurrency } from '@shared/format';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { OWED_QUERY_KEY } from '@/features/finance-admin/hooks/useOwed';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { textToValue, valueToText, type DiscountUnit } from '@/features/settings/lib/classDiscounts';
import {
  applyClientDiscountNow,
  fetchClientDiscounts,
  fetchOwnPriceContext,
  removeClientDiscounts,
  saveClientDiscounts,
  setOwnMonthlyPrice,
  uniqueEmails,
  type ClientDiscountRow,
  type ClientTarget,
  type OwnPriceContext,
  type OwnPriceOnFile,
} from './clientActionsService';
import { ownUpfrontFromMonthly } from '@shared/classCharge';
import { currencyOf } from '@shared/currency';

import { queryKeys } from '@/lib/queryKeys';
/**
 * Give one client, or every ticked client, a special price (owner, 2 Dec 2026: from the client,
 * never by typing their email into Settings). The discount is kept on the family's email, so it
 * covers every child of the family; prefilled with the one already on file, else 10% off.
 */
export function ClientDiscountDialog({ clients, onClose }: { clients: ClientTarget[]; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  // Wording for studios without classes (owner, 24 Dec 2026: no class words where there are none).
  const { classes } = useWorkModes();
  // "Own price a month" works only on classes: offered with Classes ticked or open class
  // enrolments, and always while one is on file, so nothing saved disappears (owner, 24 Dec 2026).
  const hasClassEnrolments = useHasClassEnrolments(!classes);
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
  const upfrontReleased = useIsReleased()('own_upfront');
  const personIds = clients.map((c) => c.personId).filter((pid): pid is string => !!pid);
  const [ownOnFile, setOwnOnFile] = useState<OwnPriceOnFile[]>([]);
  const [ownLoaded, setOwnLoaded] = useState(false);
  // Paying the whole term up front (owner, 21 Dec 2026): worked out from the price a month and
  // editable; shown when they pay for a term.
  const [ownTerm, setOwnTerm] = useState<Pick<OwnPriceContext, 'term' | 'roundMinor'>>({ term: null, roundMinor: 500 });
  const [upfrontText, setUpfrontText] = useState('');
  const [upfrontEdited, setUpfrontEdited] = useState(false);
  const [valueText, setValueText] = useState('10');
  const [note, setNote] = useState('');
  /** Typed in already: what is on file, once it has loaded, no longer fills the form in. */
  const typed = useRef(false);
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
        if (first && !typed.current) {
          setUnit(first.unit);
          setValueText(valueToText(first.unit, first.value));
          setNote(first.note ?? '');
        }
      },
      () => !cancelled && setExisting([]),
    );
    if (ownReleased && personIds.length > 0) {
      fetchOwnPriceContext(tenant.id, personIds).then(
        ({ onFile: rows, term, roundMinor }) => {
          if (cancelled) return;
          setOwnLoaded(true);
          setOwnTerm({ term: upfrontReleased ? term : null, roundMinor });
          if (rows.length === 0) return;
          setOwnOnFile(rows);
          if (typed.current) return;
          // An own price on file is what they pay: start from it.
          setUnit('fixed');
          setValueText(valueToText('amount', rows[0].own_monthly_minor));
          setNote(rows[0].own_price_note ?? '');
          if (rows[0].own_upfront_minor != null) {
            setUpfrontText(valueToText('amount', rows[0].own_upfront_minor));
            setUpfrontEdited(true);
          }
        },
        () => !cancelled && setOwnLoaded(true),
      );
    } else {
      setOwnLoaded(true);
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the clients are fixed for the dialog's life
  }, [tenant?.id]);

  const kept = useKeptTyping({
    key: `client-discount:${clients.map((c) => c.personId ?? c.email ?? c.name).sort().join(',')}`,
    values: { unit, valueText, note, upfrontText, upfrontEdited, applyNow },
    restore: (v) => {
      typed.current = true;
      setUnit(v.unit);
      setValueText(v.valueText);
      setNote(v.note);
      setUpfrontText(v.upfrontText);
      setUpfrontEdited(v.upfrontEdited);
      setApplyNow(v.applyNow);
    },
    // What is on file fills the form in first.
    ready: existing !== null && ownLoaded,
  });

  // Up front worked out from the price a month typed so far (the prefill until it is edited).
  const workedOutUpfront = (() => {
    const monthly = textToValue('amount', valueText);
    return ownTerm.term && monthly !== null ? ownUpfrontFromMonthly(monthly, ownTerm.term, ownTerm.roundMinor) : null;
  })();
  const upfrontShown = upfrontEdited ? upfrontText : workedOutUpfront !== null ? valueToText('amount', workedOutUpfront) : '';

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
        setMessage({ ok: false, text: t(classes ? 'client_actions.discount.now_failed' : 'client_actions.discount.now_failed_general') });
        return;
      }
    }
    kept.done();
    setMessage({ ok: true, text: changed > 0 ? `${text} ${t(classes ? 'client_actions.discount.now_done' : 'client_actions.discount.now_done_general', { count: changed })}` : text });
    await queryClient.invalidateQueries({ queryKey: queryKeys.classDiscountClients(tenant?.id) });
    if (changed > 0) {
      await queryClient.invalidateQueries({ queryKey: [OWED_QUERY_KEY] });
      await queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailEnrolments() });
    }
  };

  const refreshClasses = async () => {
    await queryClient.invalidateQueries({ queryKey: [OWED_QUERY_KEY] });
    await queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailEnrolments() });
    await queryClient.invalidateQueries({ queryKey: queryKeys.classDiscountClients(tenant?.id) });
  };

  const saveOwn = async (monthlyMinor: number | null, upfrontMinor: number | null = null) => {
    setBusy(true);
    setMessage(null);
    try {
      const changed = await setOwnMonthlyPrice(personIds, monthlyMinor, note.trim() || null, upfrontMinor);
      kept.done();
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
      // Up front: kept only when it differs from the worked-out amount, so a later change to the
      // price a month works it out again.
      const upfront = ownTerm.term ? textToValue('amount', upfrontShown) : null;
      if (ownTerm.term && upfrontShown.trim() !== '' && upfront === null) {
        setInvalid(true);
        return;
      }
      const workedOut = ownTerm.term ? ownUpfrontFromMonthly(monthly, ownTerm.term, ownTerm.roundMinor) : null;
      await saveOwn(monthly, upfront !== null && upfront !== workedOut ? upfront : null);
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
        <KeptTyping kept={kept} />
        <p className="text-sm">
          <span className="font-medium">{t('client_actions.discount.for')}</span> {names}
        </p>
        <p className="text-xs text-muted-foreground">
          {t(
            nowReleased
              ? classes ? 'client_actions.discount.hint_now' : 'client_actions.discount.hint_now_general'
              : classes ? 'client_actions.discount.hint' : 'client_actions.discount.hint_general',
          )}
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
                  typed.current = true;
                  setUnit(e.target.value as DiscountUnit | 'fixed');
                  setInvalid(false);
                }}
              >
                <option value="percent">{t('settings.class_discounts.unit_percent')}</option>
                <option value="amount">{t('settings.class_discounts.unit_amount', { currency })}</option>
                {ownReleased && personIds.length > 0 && (classes || hasClassEnrolments || ownOnFile.length > 0) && (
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
                  typed.current = true;
                  setValueText(e.target.value);
                  setInvalid(false);
                }}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-note`} className="block text-sm font-medium">
                {t('settings.class_discounts.note')}
              </label>
              <Input id={`${id}-note`} value={note} onChange={(e) => { typed.current = true; setNote(e.target.value); }} />
            </div>
          </div>
        )}
        {unit === 'fixed' && showForm && ownTerm.term && (
          <div className="space-y-1">
            <label htmlFor={`${id}-upfront`} className="block text-sm font-medium">
              {t('client_actions.discount.upfront_label', { currency })}
            </label>
            <Input
              id={`${id}-upfront`}
              type="number"
              className="w-28"
              inputMode="decimal"
              value={upfrontShown}
              onChange={(e) => {
                typed.current = true;
                setUpfrontText(e.target.value);
                setUpfrontEdited(true);
                setInvalid(false);
              }}
            />
            {workedOutUpfront !== null && (
              <p className="text-xs text-muted-foreground">
                {t('client_actions.discount.upfront_hint', {
                  amount: formatCurrency(workedOutUpfront, currency, i18n.language),
                  months: ownTerm.term.months.length,
                  pct: ownTerm.term.upfrontPct,
                })}
              </p>
            )}
          </div>
        )}
        {unit === 'fixed' && showForm && (
          <p className="text-xs text-muted-foreground">{t('client_actions.discount.fixed_hint')}</p>
        )}
        {nowReleased && unit !== 'fixed' && emails.length > 0 && !message?.ok && (
          <label className="flex items-start gap-2 text-sm">
            <Checkbox className="mt-1" checked={applyNow} onCheckedChange={setApplyNow} />
            <span>
              {t(classes ? 'client_actions.discount.now_label' : 'client_actions.discount.now_label_general')}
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
