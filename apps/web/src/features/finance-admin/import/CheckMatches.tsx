import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { formatCalendarDay, formatCurrency, localeFor } from '@shared/format';
import { currencyOf } from '@shared/currency';
import { Button } from '@/components/ui/button';
import { RememberedFold, StatePill } from '@/components/ui/fold';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { ImportedReceiptsService, type ClientContact } from './importedReceipts';
import { CheckMatchesService, groupSuggestions, type MatchGroup, type SuggestedPayment } from './checkMatches';

/**
 * "Could you check these for us?": every payment with a likely client, one line per payer, each
 * ticked with its likely answer. One press confirms them all; "Not them" leaves that payer
 * unlinked for good. Nothing is linked until the studio says so, and nothing here blocks anything.
 */
export function CheckMatches() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [later, setLater] = useState(false);

  const suggestions = useQuery({
    queryKey: queryKeys.importMatches(tenant?.id),
    queryFn: () => CheckMatchesService.list(tenant!.id),
    enabled: !!tenant?.id,
  });
  const clientsQuery = useQuery({
    queryKey: queryKeys.importedIncomeClients(tenant?.id),
    queryFn: () => ImportedReceiptsService.clients(tenant!.id),
    enabled: !!tenant?.id,
  });
  const clients = useMemo(() => new Map((clientsQuery.data ?? []).map((c) => [c.id, c])), [clientsQuery.data]);
  // Only suggestions for clients still here.
  const groups = useMemo(
    () => groupSuggestions(suggestions.data ?? []).filter((g) => clients.has(g.personId)),
    [suggestions.data, clients],
  );

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.importMatches() });
    await queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome() });
    await queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailImportedIncome() });
  };

  // One answer per payer: the database gives it to the payer's other rows too.
  const answer = useMutation({
    mutationFn: async (items: Array<{ group: MatchGroup; personId: string | null }>) => {
      for (const { group, personId } of items) await ImportedReceiptsService.setClient(group.payments[0].id, personId);
    },
    onSettled: refresh,
  });

  if (later || groups.length === 0) return null;
  const ticked = groups.filter((g) => !unticked.has(g.key));
  const toggle = (key: string) =>
    setUnticked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <RememberedFold
      id="import.check-matches"
      title={t('import_matches.title')}
      aside={<StatePill tone="attention">{t('import_matches.waiting', { count: groups.length })}</StatePill>}
    >
      <p className="text-sm text-gray-600">{t('import_matches.intro', { count: groups.length })}</p>
      {answer.isError && (
        <p className="text-sm text-destructive" role="alert">
          {t('import_matches.failed')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={ticked.length === 0}
          isLoading={answer.isPending}
          onClick={() => answer.mutate(ticked.map((group) => ({ group, personId: group.personId })))}
        >
          {t('import_matches.confirm_all', { count: ticked.length })}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setLater(true)}>
          {t('import_matches.later')}
        </Button>
      </div>
      <ul className="space-y-3">
        {groups.map((group) => (
          <MatchLine
            key={group.key}
            group={group}
            client={clients.get(group.personId)!}
            ticked={!unticked.has(group.key)}
            onToggle={() => toggle(group.key)}
            onNotThem={() => answer.mutate([{ group, personId: null }])}
            busy={answer.isPending}
          />
        ))}
      </ul>
    </RememberedFold>
  );
}

function MatchLine({
  group,
  client,
  ticked,
  onToggle,
  onNotThem,
  busy,
}: {
  group: MatchGroup;
  client: ClientContact;
  ticked: boolean;
  onToggle: () => void;
  onNotThem: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  return (
    <li className="rounded border p-3 text-sm">
      <label className="flex items-start gap-2 font-medium">
        <input type="checkbox" className="mt-1" checked={ticked} onChange={onToggle} />
        <span dir="auto">
          {t('import_matches.line', { payer: group.payerName, name: client.name, count: group.payments.length })}
        </span>
      </label>
      {/* The whole rows and the whole client, side by side; stacked on a phone. */}
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs text-gray-500">{t('import_matches.from_sheet', { count: group.payments.length })}</p>
          {group.payments.map((p) => (
            <PaymentRow key={p.id} payment={p} />
          ))}
        </div>
        <div className="space-y-1 rounded bg-gray-50 p-2 text-xs">
          <p className="text-gray-500">{t('finance.import.receipts.suggest_client')}</p>
          <p dir="auto">{client.name}</p>
          <p dir="ltr">{client.email || t('finance.import.receipts.suggest_no_email')}</p>
          {client.phone && <p dir="ltr">{client.phone}</p>}
        </div>
      </div>
      <Button type="button" variant="outline" size="sm" className="mt-2" disabled={busy} onClick={onNotThem}>
        {t('import_matches.not_them')}
      </Button>
    </li>
  );
}

/** Every detail the sheet gave for one payment, under the sheet's own names where it had them. */
function PaymentRow({ payment: p }: { payment: SuggestedPayment }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const currency = currencyOf(tenant?.currency);
  const facts: Array<[string, string | null]> = [
    [t('import_matches.field.name'), p.payer_name],
    [t('import_matches.field.email'), p.payer_email],
    [t('import_matches.field.date'), formatCalendarDay(p.income_date, localeFor(i18n.language))],
    [t('import_matches.field.amount'), formatCurrency(p.amount_minor, currency, i18n.language)],
    [t('import_matches.field.method'), p.payment_method],
    [t('import_matches.field.job'), p.job_name],
    [t('import_matches.field.description'), p.description],
    [t('import_matches.field.receipt'), [p.receipt_book, p.receipt_number].filter(Boolean).join('/') || null],
    ...p.extra.map((e): [string, string | null] => [e.label, e.value]),
  ];
  const source = [p.file_name, p.sheet_name].filter(Boolean).join(' · ');
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 rounded border bg-white p-2 text-xs">
      {facts
        .filter(([, v]) => v)
        .map(([label, value], i) => (
          <div key={i} className="contents">
            <dt className="text-gray-500" dir="auto">
              {label}
            </dt>
            <dd dir="auto">{value}</dd>
          </div>
        ))}
      {source && (
        <>
          <dt className="text-gray-500">{t('import_matches.field.source')}</dt>
          <dd dir="auto">{source}</dd>
        </>
      )}
    </dl>
  );
}
