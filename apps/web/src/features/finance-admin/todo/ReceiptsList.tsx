import { useCallback, useId, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { formatCalendarDay, formatCurrency, formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { currencyOf } from '@shared/currency';
import { receiptBox } from '@shared/paymentReceipt';
import { RECEIPT_COMMENT_MAX } from '@shared/receiptComment';
import { Button } from '@/components/ui/button';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { Badge } from '@/components/ui/badge';
import { ShowMore } from '@/components/ui/show-more';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { MadeNotSent } from '@/features/receipts/MadeNotSent';
import { WhoGetsReceipts } from '@/features/receipts/WhoGetsReceipts';
import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { PaymentReceiptService } from '@/features/receipts/paymentReceiptService';
import { ImportedReceiptRow, type RowState } from '../import/ImportedReceiptRow';
import { IncomeClientSelect } from '../import/IncomeClientSelect';
import { ImportedReceiptsService } from '../import/importedReceipts';
import type { ReceiptSource } from './paymentsTodo';
import { receiptLists, useReceiptRecords, type ReceiptLine } from './useReceiptLists';

/** How many rows show before "Show more". */
const PAGE = 30;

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
  const [summary, setSummary] = useState<{ made: number; failed: number } | null>(null);
  const [madeNow, setMadeNow] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState(PAGE);
  const [search, setSearch] = useState('');
  const searchId = useId();
  const searching = search.trim() !== '';

  const onState = useCallback((id: string, state: RowState) => {
    setStates((prev) => (prev[id]?.ready === state.ready && prev[id]?.save === state.save && prev[id]?.comment === state.comment ? prev : { ...prev, [id]: state }));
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
        queryKeys.studentDetailPayments(),
        queryKeys.studentDetailImportedIncome(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );

  /** Ready for "Make receipts": a receipt can be made with nothing more to fill in. */
  const ready = (line: ReceiptLine): boolean => {
    if (line.kind === 'imported') return states[line.income.id]?.ready === true;
    const box = receiptBox(line.payment, { invoicingProvider, clientEmail: line.payment.person?.email });
    return box.state === 'can_create' && !box.needsEmail;
  };

  // Make N receipts opens its panel; the press in it makes them (owner, 29 Dec 2026: two presses).
  const [bulkOpen, setBulkOpen] = useState(false);
  const make = useMutation({
    mutationFn: async ({ list, comment }: { list: ReceiptLine[]; comment?: string }) => {
      const done: string[] = [];
      const failed: Record<string, string> = {};
      const sheet: Array<Extract<ReceiptLine, { kind: 'imported' }>> = [];
      for (const line of list) {
        if (line.kind !== 'imported') continue;
        // An email still being typed is saved first; the receipt is made with what is saved.
        if ((await states[line.income.id]?.save()) === false) failed[line.key] = t('finance.import.receipts.refusal.no_email');
        else sheet.push(line);
      }
      if (sheet.length > 0) {
        const results = await ImportedReceiptsService.make(sheet.map((r) => ({ income_id: r.income.id, comment: comment || states[r.income.id]?.comment })));
        for (const res of results) {
          if (res.ok) done.push(`i:${res.income_id}`);
          else failed[`i:${res.income_id}`] = t(`finance.import.receipts.refusal.${res.reason}`);
        }
      }
      // One at a time: the receipt service is asked once per payment, and a refusal stops only that row.
      for (const line of list) {
        if (line.kind !== 'payment') continue;
        try {
          // Left empty: each gets its own comment, as its own box shows it (the server makes the same).
          await PaymentReceiptService.create(line.paymentId, 'later', comment || undefined);
          done.push(line.key);
        } catch (err) {
          const reason = (err as { reason?: string }).reason;
          failed[line.key] = reason ? t(`finance.receipt_box.refusal.${reason}`) : friendlyError(err, t);
        }
      }
      return { done, failed, asked: list.map((r) => r.key) };
    },
    onSuccess: ({ done, failed, asked }) => {
      setRefusals((prev) => {
        const next = { ...prev };
        for (const key of asked) delete next[key];
        return { ...next, ...failed };
      });
      setMadeNow((prev) => new Set([...prev, ...done]));
      setSummary({ made: done.length, failed: Object.keys(failed).length });
      setSelected(new Set());
      setBulkOpen(false);
    },
    // Also after a failure part of the way: some receipts may have been made.
    onSettled: () => refresh(),
  });

  if (records.isLoading) return <p role="status">{t('common.loading')}</p>;
  if (records.error) return <div className="alert-error" role="alert">{friendlyError(records.error, t)}</div>;

  const money = (minor: number, cur?: string) => formatCurrency(minor, cur ? currencyOf(cur) : currency, i18n.language);
  const day = (iso: string) =>
    iso.length === 10 ? formatCalendarDay(iso, locale) : formatDate(iso, locale, { timeZone: STUDIO_TIME_ZONE });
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

  const { open, notSent, done, old } = lists;
  const visible = open.slice(0, shown);
  const readyLines = possible ? visible.filter(ready) : [];
  const chosen = readyLines.filter((r) => selected.has(r.key));
  const allChosen = readyLines.length > 0 && chosen.length === readyLines.length;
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

      {make.error && (
        <div className="alert-error" role="alert">
          {make.error.message === 'receipts_unavailable' ? t('finance.import.receipts.unavailable') : friendlyError(make.error, t)}
        </div>
      )}
      {summary && (
        <p className="text-sm" role="status">
          {summary.made > 0 && t('finance.import.receipts.summary_made', { count: summary.made })}
          {summary.failed > 0 && ` ${t('finance.import.receipts.summary_failed', { count: summary.failed })}`}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <label htmlFor={searchId} className="sr-only">
            {t('finance.import.receipts.search')}
          </label>
          <Search aria-hidden className="pointer-events-none absolute start-3 top-3 h-4 w-4 text-gray-500" />
          <input
            id={searchId}
            className="form-input w-full"
            style={{ paddingInlineStart: '2.25rem' }}
            dir="auto"
            placeholder={t('finance.import.receipts.search')}
            autoComplete="off"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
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
        {searching && (
          <>
            <span className="text-sm text-gray-600" role="status">
              {t('finance.import.receipts.found', { shown: lists.shown, count: lists.total })}
            </span>
            <button type="button" className="text-sm text-primary underline" onClick={() => setSearch('')}>
              {t('common.clear')}
            </button>
          </>
        )}
      </div>

      <MadeNotSent
        items={notSent.map((line) => ({ paymentId: line.paymentId!, name: nameOf(line), facts: factsOf(line) }))}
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
          {possible && (
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={allChosen}
                  disabled={readyLines.length === 0 || busy}
                  onChange={(e) => setSelected(e.target.checked ? new Set(readyLines.map((r) => r.key)) : new Set())}
                />
                {t('finance.import.receipts.select_all', { count: readyLines.length })}
              </label>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={chosen.length === 0 || busy}
                aria-expanded={bulkOpen}
                onClick={() => setBulkOpen(true)}
              >
                {t('finance.import.receipts.make_selected', { count: chosen.length })}
              </Button>
            </div>
          )}
          {bulkOpen && chosen.length > 0 && (
            <MakeManyPanel
              count={chosen.length}
              busy={busy}
              onMake={(comment) => make.mutate({ list: chosen, comment })}
              onCancel={() => setBulkOpen(false)}
            />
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
                  onMake={() => make.mutate({ list: [line] })}
                  onState={onState}
                />
              ) : (
                <li key={line.key} className="rounded border p-3" data-testid="todo-receipt-row">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-1"
                      aria-label={t('finance.todo.select_row', { name: line.name ?? '' })}
                      checked={selected.has(line.key) && ready(line)}
                      disabled={!ready(line) || busy}
                      onChange={(e) => toggle(line.key, e.target.checked)}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium" dir="auto">{nameOf(line)}</p>
                      <p className="text-gray-600" dir="auto">{factsOf(line)}</p>
                      <PaymentReceiptBox
                        paymentId={line.paymentId}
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
          {open.length > shown && (
            <Button type="button" variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>
              {t('finance.todo.show_more', { count: open.length - shown })}
            </Button>
          )}
        </section>
      )}

      {done.length > 0 && (
        <Fold key={`done-${searching}`} open={searching} label={t('finance.import.receipts.made_title', { count: done.length })} lines={done}>
          {(line) => (
            <>
              <LineFacts name={nameOf(line)} facts={factsOf(line)} />
              {line.kind === 'imported' && <IncomeClientSelect row={line.income} clients={clients} />}
              {line.paymentId && <PaymentReceiptBox paymentId={line.paymentId} onChanged={() => void refresh()} />}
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
 * Making several receipts at once (owner, 29 Dec 2026: "the popup only has the optional comment to
 * apply to all, and says that the comment otherwise has the default"): one optional comment, in
 * the page under the button, and the press that makes them.
 */
function MakeManyPanel({ count, busy, onMake, onCancel }: { count: number; busy: boolean; onMake: (comment?: string) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const [comment, setComment] = useState('');
  const kept = useKeptTyping({ key: tenant?.id ? `receipts-comment-for-all:${tenant.id}` : null, values: comment, restore: setComment });
  const typed = comment.replace(/\s+/g, ' ').trim();
  return (
    <div className="space-y-2 rounded border bg-gray-50 p-3 text-sm" role="group" aria-labelledby={id} data-testid="make-many-panel">
      <KeptTyping kept={kept} />
      <label id={id} htmlFor={`${id}-comment`} className="font-medium">
        {t('finance.receipt_comment.for_all', { count })}
      </label>
      <textarea
        id={`${id}-comment`}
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
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" size="sm" disabled={busy} isLoading={busy} onClick={() => {
            kept.done();
            onMake(typed || undefined);
          }}>
          {t('finance.import.receipts.make_confirm', { count })}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
          {t('finance.receipt_box.cancel')}
        </Button>
      </div>
    </div>
  );
}

function LineFacts({ name, facts }: { name: string; facts: string }) {
  return (
    <p dir="auto">
      <span className="font-medium">{name}</span> · <span className="text-gray-600">{facts}</span>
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
