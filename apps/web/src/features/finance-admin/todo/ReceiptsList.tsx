import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { formatCalendarDay, formatCurrency, formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { currencyOf } from '@shared/currency';
import { receiptBox, receiptNeedsClientEmail, receiptNotSentIsKnown, type ReceiptBox } from '@shared/paymentReceipt';
import type { ManualPaymentMethod } from '@shared/paymentMethods';
import { RECEIPT_COMMENT_MAX } from '@shared/receiptComment';
import { Button } from '@/components/ui/button';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useOnePress } from '@/hooks/useOnePress';
import { useTenant } from '@/hooks/useTenant';
import { Badge } from '@/components/ui/badge';
import { ShowMore } from '@/components/ui/show-more';
import { ListSearchInput, NoSearchMatches } from '@/components/shared/table';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { PersonName } from '@/features/people/components/PersonName';
import { MadeNotSent } from '@/features/receipts/MadeNotSent';
import { DontSendTick } from '@/features/receipts/DontSendTick';
import { useInvoicingName, WhyNoReceipt } from '@/features/receipts/WhyNoReceipt';
import { WhoGetsReceipts } from '@/features/receipts/WhoGetsReceipts';
import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { PaymentReceiptService } from '@/features/receipts/paymentReceiptService';
import { ImportedReceiptRow, type RowState } from '../import/ImportedReceiptRow';
import { IncomeClientSelect } from '../import/IncomeClientSelect';
import {
  ImportedReceiptsService,
  importedRowMethod,
  importedRowNeeds,
  importedRowNotSent,
  prefilledEmail,
  type RowNeed,
  type SendResult,
} from '../import/importedReceipts';
import { ReceiptMethodOptions } from '../import/ReceiptMethodOptions';
import type { ReceiptSource } from './paymentsTodo';
import { receiptLists, useReceiptRecords, type ReceiptLine } from './useReceiptLists';

/** How many rows show before "Show more". */
const PAGE = 30;

/** What a payment is waiting for, as the lines at the top count it. */
type Missing = 'method' | 'name' | 'email' | 'refused';
const MISSING_OF: Record<RowNeed, Missing> = {
  method: 'method',
  name: 'name',
  email: 'email',
  email_incomplete: 'email',
  email_in_use: 'email',
};
const MISSING: Missing[] = ['method', 'name', 'email', 'refused'];

/** One payment of a run that got no receipt, and why. */
interface NotMade {
  key: string;
  name: string;
  facts: string;
  why: string;
}

const SOURCES: ReceiptSource[] = ['all', 'imported', 'here'];

/**
 * Receipts (owner, 29 Dec 2026: "we need a new tab for receipts for imported payments"): one list
 * for Finance > Payments > Receipts and for the Import page (imported payments only there). Search
 * by name; Make receipt, for one or for every ticked row, makes and sends nothing; what is made and
 * not sent waits at the top until it is, also after leaving the page; every receipt made stays
 * below, to open or send again.
 */
export function ReceiptsList({
  importedOnly = false,
  source = 'all',
  onSource,
}: {
  importedOnly?: boolean;
  source?: ReceiptSource;
  onSource?: (source: ReceiptSource) => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const locale = localeFor(i18n.language);
  const records = useReceiptRecords(importedOnly);
  const { tenant, clients, imported, withoutReceipt, withReceipt, possible } = records;
  const currency = currencyOf(tenant?.currency);
  const invoicingProvider = tenant?.invoicing_provider;

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [states, setStates] = useState<Record<string, RowState>>({});
  const [refusals, setRefusals] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<{ made: number; failed: NotMade[] } | null>(null);
  /** Only the payments with this missing: the ones there when it was pressed, so one doesn't vanish as it is filled in. */
  const [only, setOnly] = useState<{ missing: Missing; keys: Set<string> } | null>(null);
  const provider = useInvoicingName();
  const [madeNow, setMadeNow] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState(PAGE);
  const [search, setSearch] = useState('');
  const searchId = useId();
  const searching = search.trim() !== '';

  const onState = useCallback((id: string, state: RowState) => {
    setStates((prev) => (prev[id]?.ready === state.ready && prev[id]?.needs.join() === state.needs.join() && prev[id]?.save === state.save && prev[id]?.comment === state.comment ? prev : { ...prev, [id]: state }));
  }, []);

  const lists = useMemo(
    () =>
      receiptLists({
        imported,
        withoutReceipt,
        withReceipt,
        clients,
        invoicingProvider,
        source: importedOnly ? 'imported' : source,
        search,
        madeNow,
      }),
    [imported, withoutReceipt, withReceipt, clients, invoicingProvider, importedOnly, source, search, madeNow],
  );

  const refresh = () =>
    Promise.all(
      [
        queryKeys.importedIncome(),
        queryKeys.importedIncomeClients(),
        queryKeys.paymentsTodoReceipts(),
        queryKeys.paymentsWithReceipt(),
        queryKeys.paymentReceipt(),
        queryKeys.paymentsLog(),
        // A row that became a payment leaves the imported list: the charts' payments refresh with it.
        queryKeys.paidPayments(),
        queryKeys.studentDetailPayments(),
        queryKeys.studentDetailImportedIncome(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );

  const needsEmail = receiptNeedsClientEmail(invoicingProvider);
  const boxOf = (line: Extract<ReceiptLine, { kind: 'payment' }>) =>
    receiptBox(line.payment, { invoicingProvider, clientEmail: line.payment.person?.email });
  /** What this payment still waits for; as typed so far where its row is on the page. */
  const missingOf = (line: ReceiptLine): Missing[] => {
    if (line.kind === 'imported') {
      const row = line.income;
      const needs = states[row.id]?.needs ?? importedRowNeeds(row, prefilledEmail(row, clients), importedRowMethod(row), needsEmail, clients);
      return [...new Set(needs.map((n) => MISSING_OF[n]))];
    }
    const box = boxOf(line);
    if (box.state === 'unsure') return ['refused'];
    if (box.state !== 'can_create') return [];
    return [...(box.needsEmail ? ['email' as const] : []), ...(box.problem ? ['refused' as const] : [])];
  };
  /** Ready for "Make receipts": a receipt can be made with nothing more to fill in. */
  const ready = (line: ReceiptLine): boolean => {
    if (line.kind === 'imported') return states[line.income.id]?.ready === true;
    const box = boxOf(line);
    return box.state === 'can_create' && !box.needsEmail;
  };
  /** Why the invoicing service has no receipt for it, in words. */
  const whyNotMade = (box: ReceiptBox): string | null => {
    if (box.state === 'can_create') return t(`finance.receipt_problem.${box.problem ?? 'unknown'}`, { provider });
    if (box.state === 'unsure') return t('finance.import.receipts.refusal.unsure', { provider });
    return box.state === 'making' && box.retrying ? t('finance.import.receipts.refusal.retrying', { provider }) : null;
  };
  const whyRefused = (res: Extract<SendResult, { ok: false }>): string =>
    res.reason === 'refused'
      ? t(`finance.receipt_problem.${res.problem ?? 'unknown'}`, { provider })
      : t(`finance.import.receipts.refusal.${res.reason === 'email_in_use' && !res.name ? 'email_in_use_unknown' : res.reason}`, {
          provider,
          name: res.name ?? undefined,
        });

  // "Paid by" for every ticked payment that has none (owner, 29 Dec 2026), each saved as if chosen on its row.
  const setMethods = useMutation({
    mutationFn: async ({ ids, method }: { ids: string[]; method: ManualPaymentMethod }) => {
      for (const id of ids) await ImportedReceiptsService.saveMethod(id, method);
      return ids.length;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome() }),
  });

  const money = (minor: number, cur?: string) => formatCurrency(minor, cur ? currencyOf(cur) : currency, i18n.language);
  const day = (iso: string) =>
    iso.length === 10 ? formatCalendarDay(iso, locale) : formatDate(iso, locale, { timeZone: STUDIO_TIME_ZONE });
  const personOf = (line: ReceiptLine) => (line.kind === 'imported' ? line.income.person_id : line.payment.person?.id);
  const nameOf = (line: ReceiptLine) => line.name ?? t('finance.import.receipts.no_name');
  const methodOf = (line: ReceiptLine) =>
    line.kind === 'payment' && line.payment.payment_method
      ? t(`finance.payment_method.${line.payment.payment_method}`, { defaultValue: line.payment.payment_method })
      : null;
  const factsOf = (line: ReceiptLine) =>
    [
      line.date ? day(line.date) : null,
      line.kind === 'payment' ? money(line.payment.total_amount_minor, line.payment.currency) : money(line.income.amount_minor),
      line.kind === 'imported' ? line.income.job_name : methodOf(line),
    ]
      .filter(Boolean)
      .join(' · ');

  /** What saves a client detail still being typed, for each recorded payment in view. */
  const detailSaves = useRef(new Map<string, () => Promise<boolean>>());
  const make = useMutation({
    mutationFn: async ({ list, comment }: { list: ReceiptLine[]; comment?: string }) => {
      const done: string[] = [];
      const failed: Record<string, string> = {};
      const sheet: Array<Extract<ReceiptLine, { kind: 'imported' }>> = [];
      for (const line of list) {
        if (line.kind !== 'imported') continue;
        // An email still being typed is saved first; the receipt is made with what is saved.
        const saved = await states[line.income.id]?.save();
        if (saved === false) failed[line.key] = t('finance.import.receipts.refusal.no_email', { provider });
        else if (saved === 'details') failed[line.key] = t('finance.receipt_details.check_first');
        else sheet.push(line);
      }
      if (sheet.length > 0) {
        const results = await ImportedReceiptsService.make(sheet.map((r) => ({ income_id: r.income.id, comment: comment || states[r.income.id]?.comment })));
        for (const res of results) {
          if (res.ok) done.push(`i:${res.income_id}`);
          else failed[`i:${res.income_id}`] = whyRefused(res);
        }
      }
      // One at a time: the receipt service is asked once per payment, and a refusal stops only that row.
      for (const line of list) {
        if (line.kind !== 'payment') continue;
        try {
          // A client detail still being typed is saved first: a receipt can't be changed once it is made.
          if ((await detailSaves.current.get(line.key)?.()) === false) {
            failed[line.key] = t('finance.receipt_details.check_first');
            continue;
          }
          // Left empty: each gets its own comment, as its own box shows it (the server makes the same).
          const { box } = await PaymentReceiptService.create(line.paymentId, 'later', comment || undefined);
          const why = box ? whyNotMade(box) : null;
          if (why) failed[line.key] = why;
          else done.push(line.key);
        } catch (err) {
          const reason = (err as { reason?: string }).reason;
          failed[line.key] = reason ? t(`finance.receipt_box.refusal.${reason}`) : friendlyError(err, t);
        }
      }
      return { done, failed, asked: list };
    },
    onSuccess: ({ done, failed, asked }) => {
      setRefusals((prev) => {
        const next = { ...prev };
        for (const { key } of asked) delete next[key];
        return { ...next, ...failed };
      });
      setMadeNow((prev) => new Set([...prev, ...done]));
      setSummary({
        made: done.length,
        failed: asked.filter((line) => failed[line.key]).map((line) => ({ key: line.key, name: nameOf(line), facts: factsOf(line), why: failed[line.key] })),
      });
      setSelected(new Set());
      setOnly(null); // what was refused is among the rest, with why
    },
    // Also after a failure part of the way: some receipts may have been made.
    onSettled: () => refresh(),
  });

  const press = useOnePress((what: { list: ReceiptLine[]; comment?: string }) => make.mutateAsync(what));

  if (records.isLoading) return <p role="status">{t('common.loading')}</p>;
  if (records.error) return <div className="alert-error" role="alert">{friendlyError(records.error, t)}</div>;

  const { open, notSent, done, old, never } = lists;
  const waits = possible ? MISSING.map((missing) => ({ missing, lines: open.filter((l) => missingOf(l).includes(missing)) })).filter((w) => w.lines.length > 0) : [];
  const waiting = new Set(waits.flatMap((w) => w.lines.map((l) => l.key))).size;
  const listed = only ? open.filter((l) => only.keys.has(l.key)) : open;
  const visible = listed.slice(0, shown);
  const ticked = possible ? visible.filter((r) => selected.has(r.key)) : [];
  const chosen = ticked.filter(ready);
  const allTicked = visible.length > 0 && ticked.length === visible.length;
  /**
   * What the tick at the top changes: every payment from the old system the client doesn't have a
   * receipt for yet, made or not, "Show more" or not. A search or a filter narrows it with the list.
   */
  const madeAndKept = done.filter((l) => l.kind === 'imported' && !!l.income.payment && receiptNotSentIsKnown(l.income.payment));
  const fromOld = (only ? listed : [...listed, ...notSent, ...madeAndKept]).flatMap((l) =>
    l.kind === 'imported' ? [{ id: l.income.id, off: importedRowNotSent(l.income) }] : l.incomeId ? [{ id: l.incomeId, off: l.notSent === true }] : [],
  );
  const noMethod = ticked.filter((l) => l.kind === 'imported' && missingOf(l).includes('method'));
  const busy = make.isPending;
  const makingOne = (line: ReceiptLine) => busy && make.variables?.list.length === 1 && make.variables.list[0].key === line.key;
  const toggle = (key: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  /** Only where both kinds are in one list. */
  const sheetBadge = !importedOnly && source !== 'imported' && (
    <Badge variant="secondary">{t('finance.todo.from_sheet')}</Badge>
  );

  return (
    <div className="space-y-3" data-testid="receipts-list">
      {possible && <WhoGetsReceipts />}
      {/* Receipts are on, and this service can't make them for money recorded by hand: say so, never just no button. */}
      {!possible && !!invoicingProvider && invoicingProvider !== 'none' && (
        <WhyNoReceipt title={t('finance.receipt_needs.title')} reasons={[t('finance.import.receipts.unavailable', { provider })]} />
      )}

      {make.error && (
        <div className="alert-error" role="alert">
          {make.error.message === 'receipts_unavailable' ? t('finance.import.receipts.unavailable') : friendlyError(make.error, t)}
        </div>
      )}
      {summary && (
        <div className="space-y-2 text-sm" role="status" data-testid="receipts-summary">
          {summary.made > 0 && <p>{t('finance.import.receipts.summary_made', { count: summary.made })}</p>}
          {summary.failed.length > 0 && (
            <WhyNoReceipt
              title={t('finance.import.receipts.summary_failed', { count: summary.failed.length })}
              reasons={summary.failed.map((f) => (
                <span key={f.key}>
                  <bdi className="font-medium">{f.name}</bdi> · {f.facts}: {f.why}
                </span>
              ))}
            />
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <ListSearchInput
          id={searchId}
          value={search}
          onChange={setSearch}
          placeholder={t('finance.import.receipts.search')}
        />
        {!importedOnly && onSource && imported.length > 0 && (
          <div className="inline-flex rounded border p-0.5 text-sm" role="group" aria-label={t('finance.receipts_tab.show')}>
            {SOURCES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={source === s}
                data-testid={`receipt-source-${s}`}
                className={`rounded px-3 py-1.5 ${source === s ? 'bg-primary/10 font-medium text-primary' : 'text-gray-600 hover:bg-muted'}`}
                onClick={() => onSource(s)}
              >
                {t(`finance.receipts_tab.source_${s}`)}
              </button>
            ))}
          </div>
        )}
        {/* The box's own ✕ clears it. */}
        {searching && lists.shown > 0 && (
          <span className="text-sm text-gray-600" role="status">
            {t('finance.import.receipts.found', { shown: lists.shown, count: lists.total })}
          </span>
        )}
      </div>
      <NoSearchMatches query={search} found={lists.shown} onClear={() => setSearch('')} />

      {possible && fromOld.length > 0 && (
        <div className="space-y-1 rounded border bg-gray-50 p-3" data-testid="dont-send-all">
          <DontSendTick
            incomeIds={fromOld.map((r) => r.id)}
            on={fromOld.every((r) => r.off)}
            some={fromOld.some((r) => r.off)}
            label={t('finance.dont_send.all', { count: fromOld.length })}
            disabled={busy}
          />
          <p className="text-xs text-gray-600">{t(searching || only ? 'finance.dont_send.all_what_filtered' : 'finance.dont_send.all_what')}</p>
        </div>
      )}

      <MadeNotSent
        items={notSent.map((line) => ({ paymentId: line.paymentId!, personId: personOf(line), name: nameOf(line), facts: factsOf(line) }))}
        onChanged={() => void refresh()}
      />

      {open.length === 0 ? (
        !searching && (
          <p className="text-sm text-gray-600" data-testid="todo-receipts-empty">
            {importedOnly || source === 'imported' ? t('finance.import.receipts.none_open') : t('finance.todo.receipts_none')}
          </p>
        )
      ) : (
        <section className="space-y-3 pt-2" data-testid="todo-receipts">
          <h3 className="font-semibold">{t('finance.receipts_tab.needs', { count: open.length })}</h3>
          {waits.length > 0 && !only && (
            <WhyNoReceipt
              title={t('finance.receipt_waits.title', { count: waiting })}
              reasons={waits.map((w) => (
                <span key={w.missing} className="inline-flex flex-wrap items-center gap-x-2">
                  {t(`finance.receipt_waits.${w.missing}`, { count: w.lines.length, provider })}
                  {w.lines.length < open.length && (
                    <button
                      type="button"
                      className="min-h-8 font-medium underline"
                      onClick={() => {
                        setOnly({ missing: w.missing, keys: new Set(w.lines.map((l) => l.key)) });
                        setSelected(new Set());
                        setShown(PAGE);
                      }}
                    >
                      {t('finance.receipt_waits.show')}
                    </button>
                  )}
                </span>
              ))}
            />
          )}
          {only && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border bg-gray-50 px-3 py-2 text-sm">
              <span>{t(`finance.receipt_waits.only_${only.missing}`, { provider })}</span>
              <button type="button" className="min-h-8 font-medium text-primary underline" onClick={() => setOnly(null)}>
                {t('finance.receipt_waits.show_all', { count: open.length })}
              </button>
            </div>
          )}
          {possible && (
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={allTicked}
                  disabled={visible.length === 0 || busy}
                  onChange={(e) => setSelected(e.target.checked ? new Set(visible.map((r) => r.key)) : new Set())}
                />
                {t('finance.import.receipts.select_all', { count: visible.length })}
              </label>
              <MakeMany count={chosen.length} busy={busy} onMake={(comment) => press({ list: chosen, comment })} />
              {ticked.length - chosen.length > noMethod.length && (
                <span className="text-sm text-amber-900" role="status">
                  {t('finance.receipt_waits.ticked_wait', { count: ticked.length - chosen.length })}
                </span>
              )}
            </div>
          )}
          {(noMethod.length > 0 || setMethods.isPending || setMethods.isError) && (
            <label className="flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="method-for-ticked">
              {t('finance.receipt_waits.method_for_ticked', { count: setMethods.isPending ? setMethods.variables.ids.length : noMethod.length })}
              <select
                className="form-input w-auto"
                value={setMethods.isPending ? setMethods.variables.method : ''}
                disabled={busy || setMethods.isPending}
                onChange={(e) =>
                  setMethods.mutate({
                    ids: noMethod.flatMap((l) => (l.kind === 'imported' ? [l.income.id] : [])),
                    method: e.target.value as ManualPaymentMethod,
                  })
                }
              >
                <option value="">{t('finance.import.receipts.method_pick')}</option>
                <ReceiptMethodOptions />
              </select>
              {setMethods.isError && <span role="alert" className="text-destructive">{t('common.saveFailed')}</span>}
            </label>
          )}
          <ul className="space-y-2 text-sm">
            {visible.map((line) =>
              line.kind === 'imported' ? (
                <ImportedReceiptRow
                  key={line.key}
                  row={line.income}
                  clients={clients}
                  facts={factsOf(line)}
                  badge={sheetBadge}
                  receiptsOff={!possible}
                  selected={selected.has(line.key)}
                  busy={busy}
                  making={makingOne(line)}
                  refusal={refusals[line.key]}
                  onSelect={(on) => toggle(line.key, on)}
                  onMake={() => void press({ list: [line] })}
                  onState={onState}
                />
              ) : (
                <li key={line.key} className="rounded border p-3" data-testid="todo-receipt-row">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-1"
                      aria-label={t('finance.todo.select_row', { name: line.name ?? '' })}
                      checked={selected.has(line.key)}
                      disabled={busy}
                      onChange={(e) => toggle(line.key, e.target.checked)}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium" dir="auto">
                        <PersonName personId={personOf(line)}>{nameOf(line)}</PersonName>
                      </p>
                      <p className="text-gray-600" dir="auto">{factsOf(line)}</p>
                      <PaymentReceiptBox
                        paymentId={line.paymentId}
                        onSaveDetails={(save) => {
                          if (save) detailSaves.current.set(line.key, save);
                          else detailSaves.current.delete(line.key);
                        }}
                        onMade={() => setMadeNow((prev) => new Set([...prev, line.key]))}
                        onChanged={() => void refresh()}
                      />
                    </div>
                  </div>
                  {refusals[line.key] && <p className="mt-1 text-destructive" role="alert">{refusals[line.key]}</p>}
                </li>
              ),
            )}
          </ul>
          {listed.length > shown && (
            <Button type="button" variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>
              {t('finance.todo.show_more', { count: listed.length - shown })}
            </Button>
          )}
        </section>
      )}

      {done.length > 0 && (
        <Fold key={`done-${searching}`} open={searching} label={t('finance.import.receipts.made_title', { count: done.length })} lines={done}>
          {(line) => (
            <>
              <LineFacts personId={personOf(line)} name={nameOf(line)} facts={factsOf(line)} />
              {line.kind === 'imported' && <IncomeClientSelect row={line.income} clients={clients} />}
              {line.paymentId && <PaymentReceiptBox paymentId={line.paymentId} onChanged={() => void refresh()} />}
            </>
          )}
        </Fold>
      )}

      {never.length > 0 && (
        <Fold key={`never-${searching}`} open={searching} label={t('finance.import.receipts.never_title', { count: never.length })} lines={never}>
          {(line) => (
            <>
              <LineFacts personId={personOf(line)} name={nameOf(line)} facts={factsOf(line)} />
              <p className="text-gray-600">{t('finance.import.receipts.refusal.not_positive')}</p>
            </>
          )}
        </Fold>
      )}

      {old.length > 0 && (
        <Fold key={`old-${searching}`} open={searching} label={t('finance.import.receipts.old_title', { count: old.length })} lines={old}>
          {(line) =>
            line.kind === 'imported' && (
              <>
                <LineFacts
                  personId={personOf(line)}
                  name={nameOf(line)}
                  facts={`${factsOf(line)} · ${t('finance.import.receipts.old_number', {
                    number: [line.income.receipt_book, line.income.receipt_number].filter(Boolean).join('/'),
                  })}`}
                />
                <IncomeClientSelect row={line.income} clients={clients} />
              </>
            )
          }
        </Fold>
      )}
    </div>
  );
}

/**
 * Making several receipts at once: one press makes them, and sends nothing (owner, 29 Dec 2026). With
 * two or more ticked, one optional comment for all of them is beside it ("only has the optional
 * comment to apply to all, and says that the comment otherwise has the default").
 */
function MakeMany({ count, busy, onMake }: { count: number; busy: boolean; onMake: (comment?: string) => Promise<boolean> }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const [comment, setComment] = useState('');
  const kept = useKeptTyping({ key: tenant?.id ? `receipts-comment-for-all:${tenant.id}` : null, values: comment, restore: setComment });
  const several = count > 1;
  const typed = several ? comment.replace(/\s+/g, ' ').trim() : '';
  const press = async () => {
    // When it failed, why is said at the top of the list, and the comment stays.
    if (!(await onMake(typed || undefined))) return;
    kept.done();
    setComment('');
  };
  return (
    <>
      {several && (
        <div className="w-full space-y-2 text-sm" data-testid="comment-for-all">
          <KeptTyping kept={kept} />
          <label htmlFor={id} className="font-medium">
            {t('finance.receipt_comment.for_all', { count })}
          </label>
          <textarea
            id={id}
            rows={2}
            dir="auto"
            autoComplete="off"
            maxLength={RECEIPT_COMMENT_MAX}
            className="form-input block w-full resize-none"
            value={comment}
            disabled={busy}
            onChange={(e) => setComment(e.target.value.replace(/\s*\n\s*/g, ' '))}
          />
          <p className="text-xs text-gray-600">{t('finance.receipt_comment.for_all_hint')}</p>
        </div>
      )}
      <Button type="button" variant="primary" size="sm" disabled={count === 0 || busy} isLoading={busy} onClick={() => void press()}>
        {t('finance.import.receipts.make_selected', { count })}
      </Button>
    </>
  );
}

function LineFacts({ personId, name, facts }: { personId?: string | null; name: string; facts: string }) {
  return (
    <p dir="auto">
      <span className="font-medium"><PersonName personId={personId}>{name}</PersonName></span> · <span className="text-gray-600">{facts}</span>
    </p>
  );
}

/** A list that opens with one press, a page at a time; open already while searching, so what was found is seen. */
function Fold({
  label,
  open,
  lines,
  children,
}: {
  label: string;
  open: boolean;
  lines: ReceiptLine[];
  children: (line: ReceiptLine) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(PAGE);
  return (
    <ShowMore label={label} lessLabel={t('pages.people.show_less')} openAtFirst={open}>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">{label}</h3>
        <ul className="divide-y rounded border px-3 text-sm">
          {lines.slice(0, shown).map((line) => (
            <li key={line.key} className="space-y-1 py-2">
              {children(line)}
            </li>
          ))}
        </ul>
        {lines.length > shown && (
          <Button type="button" variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>
            {t('finance.todo.show_more', { count: lines.length - shown })}
          </Button>
        )}
      </div>
    </ShowMore>
  );
}
