import { useId, useState } from 'react';
import { PayPalReferenceField } from './PayPalReferenceField';
import { referenceBody } from '../lib/payerReference';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { refreshClientLists } from '@/lib/clientLists';
import { Button } from '@/components/ui/button';
import { PersonSearchCombobox } from '@/components/shared/PersonSearchCombobox';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useRecordRequestKey } from '../hooks/useRecordRequestKey';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { recordMethodBody, type RecordMethod } from '@shared/paymentMethods';
import { OwnWayOptions } from './OwnWayOptions';
import { useManualPaymentMethods } from '../hooks/useManualPaymentMethods';
import { useLastManualMethod, useOpenItems, useStudioOfferings, type PayableItem } from '../hooks/usePayableItems';
import { NoDocumentConfirmationOption } from './NoDocumentConfirmationOption';
import { RecordedPaymentEmailBoxes } from '@/features/receipts/ReceiptEmailBoxes';
import { afterPaymentRecorded, receiptEmailsBody, useRecordedPaymentEmails, type RecordedReceiptEmails } from '@/features/receipts/receiptEmails';
import { formatPeriod, partLeftText } from './RecordPaymentModal';
import { formatCurrency } from '@shared/format';
import { friendlyError } from '@/lib/userError';
import { amountInputFromMinor, parseAmountInput } from '@shared/money';
import { currencyOf } from '@shared/currency';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { PaidAmountChoice, paidAmountMinor, type PaidMode } from './PaidAmountChoice';
import { afterPartKey } from '../lib/afterPart';
import type { ClientCameFromColumns } from '@shared/clientSources';
import { NO_CAME_FROM } from '@/features/client-sources/cameFromValue';
import { ClientSourceService } from '@/features/client-sources/clientSourceService';
import { NewClientCameFrom } from '@/features/client-sources/NewClientCameFrom';

const OTHER = 'other';

/** Pure: today in the admin's own time zone, YYYY-MM-DD. */
export function localToday(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export type Payer = { personId: string; name: string } | { newName: string; newEmail: string };

/**
 * Pure: which function to call and with what, so the payment lands where recording it from the
 * item itself would put it: a first payment or monthly fee through record-payment with the
 * enrolment, a project payment through record-job-payment, anything else as a standalone payment
 * (an offering the studio sells, or "Other" with a note).
 */
export function recordPaymentRequest(input: {
  payer: Payer;
  item: PayableItem | null;
  amountMinor: number;
  method: RecordMethod;
  note: string;
  /** PayPal only: the reference the studio typed (optional). */
  reference?: string;
  paidOn: string;
  today: string;
  sendConfirmation: boolean;
  /** "Email to client" and "Email to me", where a recorded payment gets a receipt. */
  emails?: RecordedReceiptEmails;
  /** Where someone not in the list came from. */
  cameFrom?: ClientCameFromColumns | null;
  /** The form's key: Save pressed again for the same payment records nothing new. */
  requestKey?: string;
}): { fn: 'record-payment' | 'record-job-payment'; body: Record<string, unknown> } {
  const shared: Record<string, unknown> = {
    ...recordMethodBody(input.method),
    ...(input.note.trim() ? { note: input.note.trim() } : {}),
    ...referenceBody(input.method, input.reference ?? ''),
    ...(input.paidOn && input.paidOn !== input.today ? { paid_on: input.paidOn } : {}),
    // Only an untick is sent: the server's default is to confirm.
    ...(input.sendConfirmation ? {} : { send_confirmation: false }),
    ...receiptEmailsBody(input.emails),
    ...(input.requestKey ? { request_key: input.requestKey } : {}),
  };
  const item = input.item;
  if (item?.kind === 'first' || item?.kind === 'monthly') {
    return { fn: 'record-payment', body: { engagement_id: item.engagementId, amount_minor: input.amountMinor, ...shared } };
  }
  if (item?.kind === 'part') {
    return {
      fn: 'record-payment',
      body: { engagement_id: item.engagementId, period: item.period, amount_minor: input.amountMinor, ...shared },
    };
  }
  if (item?.kind === 'job') {
    return { fn: 'record-job-payment', body: { request_id: item.requestId, amount_minor: input.amountMinor, ...shared } };
  }
  const payer =
    'personId' in input.payer
      ? { person_id: input.payer.personId }
      : {
          new_person: {
            name: input.payer.newName.trim(),
            ...(input.payer.newEmail.trim() ? { email: input.payer.newEmail.trim() } : {}),
            ...(input.cameFrom ? { came_from: input.cameFrom } : {}),
          },
        };
  return {
    fn: 'record-payment',
    body: {
      ...payer,
      ...(item?.kind === 'offering' ? { offering_id: item.offeringId } : {}),
      amount_minor: input.amountMinor,
      ...shared,
    },
  };
}

/**
 * Finance -> Payments -> "Record a payment": who paid, what it's for (their open items first,
 * then what the studio sells, then "Other"), amount, method, date and note. Everything known is
 * prefilled (today, the last method used, the item's amount); nothing here blocks, and someone
 * not in the list is added by name.
 */
/** Known details to start the form with (for example a teacher's "cash collected" note). */
export interface RecordPaymentPrefill {
  person: { id: string; name: string };
  /** The class it was for: its open item when there is one, otherwise the class itself. */
  offeringId?: string;
  /** The exact open item (e.g. job:<request id>, first:<enrolment id>), from Owed to you. */
  itemKey?: string;
  amountMinor?: number | null;
  method?: RecordMethod;
  note?: string;
  paidOn?: string;
}

/** Pure: the item to start with: the open item for the class, else the class, else the first open item. */
export function prefillItemKey(open: PayableItem[], offeringId: string | undefined): string | null {
  if (offeringId) {
    const forClass = open.find((i) => (i.kind === 'part' || i.kind === 'first' || i.kind === 'monthly') && i.offeringId === offeringId);
    if (forClass) return forClass.key;
    return `offering:${offeringId}`;
  }
  return null;
}

export function RecordAnyPaymentForm({
  onRecorded,
  prefill,
  title,
}: {
  onRecorded: (paymentId?: string) => void;
  prefill?: RecordPaymentPrefill;
  title?: string;
}) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const id = useId();
  const today = localToday();
  const methods = useManualPaymentMethods();
  const lastMethod = useLastManualMethod();

  const [person, setPerson] = useState<{ id: string; name: string } | null>(prefill?.person ?? null);
  const [notInList, setNotInList] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [cameFrom, setCameFrom] = useState(NO_CAME_FROM);
  const openItems = useOpenItems(person?.id ?? null);
  const offerings = useStudioOfferings();

  const [itemKey, setItemKey] = useState<string | null>(null);
  const prefillAmount = prefill?.amountMinor ? amountInputFromMinor(prefill.amountMinor) : null;
  const [amountText, setAmountText] = useState<string | null>(prefillAmount);
  const [methodChoice, setMethodChoice] = useState<RecordMethod | null>(prefill?.method ?? null);
  const [paidOn, setPaidOn] = useState(prefill?.paidOn && prefill.paidOn <= today ? prefill.paidOn : today);
  const [note, setNote] = useState(prefill?.note ?? '');
  const [reference, setReference] = useState('');
  const [sendConfirmation, setSendConfirmation] = useState(true);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const open = openItems.data ?? [];
  const sells = offerings.data ?? [];
  // Prefill: the class's open item (or the class), else the client's first open item, else "Other".
  const prefilledKey = prefill?.itemKey && open.some((i) => i.key === prefill.itemKey) ? prefill.itemKey : null;
  const chosenKey = itemKey ?? prefilledKey ?? prefillItemKey(open, prefill?.offeringId) ?? open[0]?.key ?? OTHER;
  const item = [...open, ...sells].find((i) => i.key === chosenKey) ?? null;
  const emails = useRecordedPaymentEmails({
    personId: person?.id,
    typedEmail: !person && notInList && newName.trim() ? newEmail : undefined,
    paidFor: {
      ...(item?.kind === 'job' ? { requestLabel: item.name } : { offeringName: item?.name }),
      paid_for_period: item?.kind === 'part' ? item.period : null,
      description: note,
      paid_at: paidOn,
    },
  });
  // Prefilled from the item, always editable (a partial payment, a discount).
  const shownAmount = amountText ?? amountInputFromMinor(item?.amountMinor);
  // Something owed (a class's first or monthly payment, the rest of a month, a payment due on a
  // project, booking, class card or shop order): "How much did they pay?", since what is not
  // paid stays owed (owner, 22 Dec 2026). A sale with nothing owed keeps the plain amount.
  const choiceReleased = useIsReleased()('part_payment_choice');
  const [pickedMode, setPaidMode] = useState<PaidMode | null>(null);
  const [partTyped, setPartText] = useState<string | null>(prefillAmount);
  const fullMinor =
    choiceReleased &&
    chosenKey !== OTHER &&
    (item?.kind === 'first' || item?.kind === 'monthly' || item?.kind === 'part' || item?.kind === 'job') &&
    item.amountMinor != null &&
    item.amountMinor > 0
      ? item.amountMinor
      : null;
  // An amount typed before who paid (or before what they owe had loaded) stays the amount: it is
  // never replaced by the full one.
  const typedMinor = amountText !== null && amountText !== prefillAmount ? parseAmountInput(amountText) : null;
  const typedOther = typedMinor !== null && typedMinor !== fullMinor;
  // A known amount below the item's (e.g. a teacher's cash note) starts on "Part of it".
  const paidMode: PaidMode =
    pickedMode ??
    (fullMinor != null && ((prefill?.amountMinor && prefill.amountMinor < fullMinor) || typedOther) ? 'part' : 'all');
  const partText = partTyped ?? (typedOther ? (amountText ?? '') : '');
  const afterPart = item?.kind === 'job' ? afterPartKey({ forWhat: item.forWhat }) : null;
  const afterPartText = afterPart ? t(afterPart) : null;
  const amountMinor = fullMinor != null ? paidAmountMinor(paidMode, fullMinor, partText) : parseAmountInput(shownAmount);
  const method: RecordMethod =
    methodChoice && methods.includes(methodChoice)
      ? methodChoice
      : lastMethod && methods.includes(lastMethod)
        ? lastMethod
        : 'cash';

  const payer: Payer | null = person
    ? { personId: person.id, name: person.name }
    : notInList && newName.trim()
      ? { newName, newEmail }
      : null;
  // What they owe is still loading: Save waits (with its loader) rather than record the money as
  // "Other", away from the booking or class it pays for, which would then still show as owed
  // (bug 30 Dec 2026: pressed within two seconds from Owed to you).
  // The same for what the studio sells: a teacher's note names the class it was for.
  const itemsLoading = (person !== null && openItems.isLoading) || offerings.isLoading;
  const ready = payer !== null && !itemsLoading && amountMinor !== null && !!paidOn && paidOn <= today;

  const itemLabel = (i: PayableItem) =>
    i.kind === 'first'
      ? t('finance.record_payment.any.item_first', { name: i.name })
      : i.kind === 'monthly'
        ? t('finance.record_payment.any.item_monthly', { name: i.name })
        : i.kind === 'part'
          ? t('finance.record_payment.any.item_part', {
              name: i.name,
              what: i.period === 'term' ? t('finance.record_payment.the_term') : formatPeriod(i.period, i18n.language),
              paid: formatCurrency(i.paidMinor, currencyOf(tenant?.currency), i18n.language),
              due: formatCurrency(i.dueMinor, currencyOf(tenant?.currency), i18n.language),
            })
          : i.kind === 'job' && i.restOf
            ? t('pages.jobs.payments.rest_of', { label: i.name })
            : i.name;

  const kept = useKeptTyping({
    key: `record-any-payment:${prefill?.itemKey ?? (prefill ? [prefill.person.id, prefill.offeringId, prefill.amountMinor].filter(Boolean).join(':') : 'new')}`,
    values: {
      person,
      notInList,
      newName,
      newEmail,
      cameFrom,
      itemKey,
      amountText,
      method: methodChoice,
      paidOn,
      note,
      reference,
      paidMode: pickedMode,
      partTyped,
      comment: emails.commentTyped,
    },
    restore: (v) => {
      setPerson(v.person);
      setNotInList(v.notInList);
      setNewName(v.newName);
      setNewEmail(v.newEmail);
      setCameFrom(v.cameFrom ?? NO_CAME_FROM);
      setItemKey(v.itemKey);
      setAmountText(v.amountText);
      setMethodChoice(v.method);
      setPaidOn(v.paidOn);
      setNote(v.note);
      setReference(v.reference);
      setPaidMode(v.paidMode);
      setPartText(v.partTyped);
      emails.setComment(v.comment ?? null);
    },
  });

  // One press of Save records one payment: the same key until the form says something else.
  const once = useRecordRequestKey({ payer, item: chosenKey, amountMinor, method, note, reference, paidOn });

  const mutation = useMutation({
    mutationFn: async () => {
      if (!payer || amountMinor === null) throw new Error(t('common.error'));
      const sent = await emails.settle();
      const { fn, body } = recordPaymentRequest({
        payer,
        item: chosenKey === OTHER ? null : item,
        amountMinor,
        method,
        note,
        reference,
        paidOn,
        today,
        sendConfirmation,
        emails: sent,
        cameFrom: tenant && 'newName' in payer ? await ClientSourceService.columnsForNewClient(tenant.id, cameFrom) : null,
        requestKey: once.key,
      });
      const { data, error } = await supabase.functions.invoke(fn, { body });
      if (error) throw error;
      if (data?.error) throw new Error(data.error as string);
      return { sent, result: (data ?? {}) as { paymentId?: string; leftMinor?: number; period?: string } };
    },
    onSuccess: ({ sent, result }) => {
      kept.done();
      // Someone not in the list was added as a client.
      if (payer && 'newName' in payer) void refreshClientLists(queryClient);
      once.markRecorded();
      // Part of a month: say what is still to pay; it stays under Owes (owner, 17 Dec 2026).
      const left = partLeftText(t, result, (minor) => formatCurrency(minor, currencyOf(tenant?.currency), i18n.language), i18n.language);
      setMessage({ kind: 'ok', text: left ? `${t('finance.record_payment.success')} ${left}` : t('finance.record_payment.success') });
      afterPaymentRecorded(sent, result);
      onRecorded(result.paymentId);
    },
    onError: (err: Error) => setMessage({ kind: 'error', text: friendlyError(err, t) }),
  });

  const chooseItem = (key: string) => {
    setItemKey(key);
    setAmountText(null); // the new item's amount, until the admin types one
    setPaidMode('all');
    setPartText(null);
  };

  return (
    <section className="space-y-4 rounded-lg border border-border p-4" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-lg font-semibold">
        {title ?? t('finance.record_payment.title')}
      </h2>
      <KeptTyping kept={kept} />

      <div className="space-y-2">
        {person ? (
          <p className="text-sm">
            <span className="font-medium">{t('finance.record_payment.any.client')}: </span>
            {person.name}{' '}
            <button
              type="button"
              className="text-primary underline underline-offset-2"
              onClick={() => {
                setPerson(null);
                setItemKey(null);
              }}
            >
              {t('finance.record_payment.any.change_client')}
            </button>
          </p>
        ) : notInList ? (
          <div className="space-y-2">
            <label className="block text-sm">
              {t('finance.record_payment.any.new_name')}
              <input
                className="mt-1 w-full rounded border border-border px-3 py-2"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                autoComplete="off"
              />
            </label>
            <label className="block text-sm">
              {t('finance.record_payment.any.new_email')}
              <input
                type="email"
                dir="ltr"
                className="mt-1 w-full rounded border border-border px-3 py-2"
                value={newEmail}
                aria-describedby={`${id}-new-email-hint`}
                onChange={(e) => setNewEmail(e.target.value)}
                autoComplete="off"
              />
              <span id={`${id}-new-email-hint`} className="mt-1 block text-xs text-muted-foreground">
                {t('finance.record_payment.any.new_hint')}
              </span>
            </label>
            <NewClientCameFrom email={newEmail} value={cameFrom} onChange={setCameFrom} sideBySide />
            <button
              type="button"
              className="text-sm text-primary underline underline-offset-2"
              onClick={() => setNotInList(false)}
            >
              {t('finance.record_payment.any.search_instead')}
            </button>
          </div>
        ) : (
          <div className="space-y-1">
            <PersonSearchCombobox
              label={t('finance.record_payment.any.client')}
              placeholder={t('finance.record_payment.any.client_placeholder')}
              onSelect={(p) => {
                setPerson({ id: p.id, name: p.name });
                setItemKey(null);
              }}
            />
            <button
              type="button"
              className="text-sm text-primary underline underline-offset-2"
              onClick={() => setNotInList(true)}
            >
              {t('finance.record_payment.any.not_in_list')}
            </button>
          </div>
        )}
      </div>

      <label className="block text-sm">
        {t('finance.record_payment.any.for')}
        <select
          className="mt-1 w-full rounded border border-border px-3 py-2"
          value={chosenKey}
          onChange={(e) => chooseItem(e.target.value)}
        >
          {open.length > 0 && (
            <optgroup label={t('finance.record_payment.any.open_items')}>
              {open.map((i) => (
                <option key={i.key} value={i.key}>
                  {itemLabel(i)}
                </option>
              ))}
            </optgroup>
          )}
          {sells.length > 0 && (
            <optgroup label={t('finance.record_payment.any.what_you_sell')}>
              {sells.map((i) => (
                <option key={i.key} value={i.key}>
                  {i.name}
                </option>
              ))}
            </optgroup>
          )}
          <option value={OTHER}>{t('finance.record_payment.any.other')}</option>
        </select>
      </label>

      {fullMinor != null ? (
        <PaidAmountChoice
          fullMinor={fullMinor}
          currency={currencyOf(tenant?.currency)}
          mode={paidMode}
          onMode={setPaidMode}
          partText={partText}
          onPartText={setPartText}
          afterPart={afterPartText}
        />
      ) : (
        <label className="block text-sm">
          {t('finance.record_payment.amount', { currency: tenant?.currency ?? '' })}
          <input
            className="mt-1 w-full rounded border border-border px-3 py-2"
            inputMode="decimal"
            dir="ltr"
            value={shownAmount}
            aria-invalid={amountMinor === null}
            aria-describedby={`${id}-amount-hint`}
            onChange={(e) => setAmountText(e.target.value)}
          />
          <span id={`${id}-amount-hint`} className="mt-1 block text-xs text-muted-foreground">
            {amountMinor === null
              ? t('finance.record_payment.amount_invalid')
              : t('finance.record_payment.any.amount_hint')}
          </span>
        </label>
      )}

      <label className="block text-sm">
        {t('finance.record_payment.method')}
        <select
          className="mt-1 w-full rounded border border-border px-3 py-2"
          value={method}
          onChange={(e) => setMethodChoice(e.target.value as RecordMethod)}
        >
          <option value="cash">{t('finance.record_payment.cash')}</option>
          <option value="bank_transfer">{t('finance.record_payment.bank')}</option>
          {methods.includes('bit') && <option value="bit">{t('payment_methods.bit')}</option>}
          {methods.includes('paypal') && <option value="paypal">{t('payment_methods.paypal')}</option>}
          <OwnWayOptions methods={methods} />
        </select>
      </label>
      {method === 'paypal' && <PayPalReferenceField value={reference} onChange={setReference} />}

      <label className="block text-sm">
        {t('finance.record_payment.any.date')}
        <input
          type="date"
          className="mt-1 w-full rounded border border-border px-3 py-2"
          value={paidOn}
          max={today}
          lang={i18n.language}
          onChange={(e) => setPaidOn(e.target.value)}
        />
      </label>

      <label className="block text-sm">
        {chosenKey === OTHER ? t('finance.record_payment.any.what_for') : t('finance.record_payment.note')}
        <input
          className="mt-1 w-full rounded border border-border px-3 py-2"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>

      <NoDocumentConfirmationOption checked={sendConfirmation} onChange={setSendConfirmation} />
      <RecordedPaymentEmailBoxes emails={emails} disabled={mutation.isPending} />

      {!payer && (
        <p id={`${id}-need-payer`} className="text-xs text-muted-foreground">
          {t('finance.record_payment.any.need_payer')}
        </p>
      )}
      {message && (
        <p
          className={`text-sm ${message.kind === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}
          role={message.kind === 'error' ? 'alert' : 'status'}
        >
          {message.text}
        </p>
      )}
      {once.recorded ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            once.recordAnother();
            emails.setComment(null); // the next payment starts with its own comment, never the last one's
            setMessage(null);
          }}
        >
          {t('finance.record_payment.record_another')}
        </Button>
      ) : (
        <Button
          type="button"
          variant="primary"
          disabled={!ready || once.saving || mutation.isPending}
          isLoading={once.saving || mutation.isPending || itemsLoading}
          aria-describedby={!payer ? `${id}-need-payer` : undefined}
          onClick={() => once.press(() => mutation.mutateAsync())}
        >
          {t('finance.record_payment.submit')}
        </Button>
      )}
    </section>
  );
}
