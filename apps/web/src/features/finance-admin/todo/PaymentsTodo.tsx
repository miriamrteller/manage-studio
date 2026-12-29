import { useState } from 'react';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';
import { PayDirectService } from '@/features/pay-direct/payDirectService';
import { ScreenshotsToMatch, screenshotToMatchMatches } from '@/features/pay-direct/ScreenshotsToMatch';
import { ListSearchInput, NoSearchMatches } from '@/components/shared/table';
import { matchesSearch } from '@shared/nameSearch';
import { OwedItemRow } from '../components/OwedItemRow';
import { CashToConfirm, cashNoteMatches } from '../components/CashToConfirm';
import type { PaymentsTodoTab } from './paymentsTodo';
import { usePaymentsTodo } from './usePaymentsTodo';

type Todo = ReturnType<typeof usePaymentsTodo>;

/**
 * The three tabs at the top of Finance > Payments (owner, 28 Dec 2026): All payments,
 * Receipts, Needs recording, each with how many are waiting. All payments is the page as it was.
 */
export function PaymentsTodoTabs({
  tab,
  onChange,
  todo,
}: {
  tab: PaymentsTodoTab;
  onChange: (tab: PaymentsTodoTab) => void;
  todo: Todo;
}) {
  const { t } = useTranslation();
  const tabs: Array<{ id: PaymentsTodoTab; label: string; count?: number }> = [
    { id: 'all', label: t('finance.todo.tab_all') },
    ...(todo.receiptsOn ? [{ id: 'receipts' as const, label: t('finance.todo.tab_receipts'), count: todo.receiptCount }] : []),
    { id: 'record', label: t('finance.todo.tab_record'), count: todo.recordCount },
  ];
  return (
    <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('finance.todo.tabs_label')}>
      {tabs.map((x) => {
        const on = x.id === tab;
        return (
          <button
            key={x.id}
            type="button"
            role="tab"
            aria-selected={on}
            data-testid={`todo-tab-${x.id}`}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm ${
              on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted'
            }`}
            onClick={() => onChange(x.id)}
          >
            {x.label}
            {x.count !== undefined && x.count > 0 && (
              <span
                className={`rounded-full px-2 text-xs font-semibold ${
                  on ? 'bg-background text-primary' : 'bg-primary/10 text-primary'
                }`}
              >
                {x.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Needs recording: money that came in but isn't recorded yet. A client's screenshot on what
 * they owe (record it right there, prefilled), cash the teachers noted, and screenshots
 * forwarded to the studio's payments address. The same rows and buttons as everywhere else.
 */
export function NeedsRecordingList({ todo }: { todo: Todo }) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const searchOn = useIsReleased()('search_by_name');
  const proofs = useQuery({
    queryKey: queryKeys.clientPaymentProofs(),
    queryFn: () => PayDirectService.listProofs(30),
    enabled: todo.owedProof.length > 0,
  });
  const screenshotFor = (requestId: string | null, engagementId: string) =>
    (proofs.data ?? []).find((p) => (requestId ? p.payment_request_id === requestId : p.engagement_id === engagementId))
      ?.image_url ?? null;

  if (todo.isLoading) return <p role="status">{t('common.loading')}</p>;
  if (todo.recordCount === 0) {
    return <p className="text-sm text-muted-foreground" data-testid="todo-record-empty">{t('finance.todo.record_none')}</p>;
  }

  // Search by name across all three kinds (owner, 29 Dec 2026).
  const owedProof = todo.owedProof.filter((item) => matchesSearch(search, [item.personName, item.name]));
  const found =
    owedProof.length +
    todo.cashNotes.filter((n) => cashNoteMatches(n, search)).length +
    todo.toMatch.filter((row) => screenshotToMatchMatches(row, search)).length;

  return (
    <section className="space-y-4" data-testid="todo-record">
      <p className="text-sm text-muted-foreground">{t('finance.todo.record_intro')}</p>
      {searchOn && <ListSearchInput id="todo-record-search" value={search} onChange={setSearch} />}
      <NoSearchMatches query={search} found={found} onClear={() => setSearch('')} />
      {owedProof.length > 0 && (
        <ul className="space-y-2">
          {owedProof.map((item) => {
            const picture = screenshotFor(item.requestId, item.engagementId);
            return (
              <li key={item.key} className="rounded border px-3" data-testid="todo-record-row">
                <p className="pt-3 text-sm font-semibold" dir="auto">
                  {item.personName}
                  {picture && (
                    <>
                      {' · '}
                      <a href={picture} target="_blank" rel="noreferrer" className="font-normal text-primary underline">
                        {t('pay_direct.studio.open_screenshot')}
                      </a>
                    </>
                  )}
                </p>
                <ul>
                  <OwedItemRow item={item} />
                </ul>
              </li>
            );
          })}
        </ul>
      )}
      <CashToConfirm search={search} />
      {todo.toMatchCount > 0 && <ScreenshotsToMatch search={search} />}
    </section>
  );
}

/**
 * Finance page: one line with what is waiting, opening the list in one tap. Hidden when
 * nothing is waiting.
 */
export function PaymentsTodoTile() {
  const { t } = useTranslation();
  const todo = usePaymentsTodo();
  if (!todo.on || (todo.receiptCount === 0 && todo.recordCount === 0)) return null;
  const parts = [
    todo.receiptCount > 0 ? t('finance.todo.tile_receipts', { count: todo.receiptCount }) : null,
    todo.recordCount > 0 ? t('finance.todo.tile_record', { count: todo.recordCount }) : null,
  ].filter(Boolean);
  const to = `/admin/finance/payments?todo=${todo.receiptCount > 0 ? 'receipts' : 'record'}`;
  return (
    <Link
      to={to}
      data-testid="payments-todo-tile"
      className="block rounded-lg border border-primary/30 bg-primary/5 p-4 font-semibold text-primary hover:bg-primary/10"
    >
      {t('finance.todo.tile', { what: parts.join(' · ') })}
    </Link>
  );
}
