import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatCurrency, localeFor } from '@shared/format';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyState } from '@/components/ui/empty-state';
import { useTenant } from '@/hooks/useTenant';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { friendlyError } from '@/lib/userError';
import { useOwed } from '../hooks/useOwed';
import { filterOwedClients, owedTotalMinor, type OwedClient, type OwedSort } from '@shared/owed';
import { OwedItemRow, owedDate } from './OwedItemRow';
import { currencyOf } from '@shared/currency';
import { HealthFundOwed } from '@/features/health-fund/components/HealthFundOwed';
import { Button } from '@/components/ui/button';
import { AskForPaymentDialog } from '@/features/ask-payment/AskForPaymentDialog';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';

/**
 * Finance > Owed to you (owner, 16 Dec 2026: "how do I check how much someone owes? We need a
 * clear and thoughtful place"). The total still to collect, then every client who owes,
 * oldest debt first. Open a client to see each item and act on it there.
 */
export function OwedToYou() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const { clients, isLoading, error } = useOwed();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<OwedSort>('oldest');
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const askReleased = useIsReleased()('ask_for_payment');
  const locale = localeFor(i18n.language);
  const currency = currencyOf(tenant?.currency);

  const shown = useMemo(() => filterOwedClients(clients, search, sort), [clients, search, sort]);
  const total = owedTotalMinor(clients);

  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-2xl font-bold text-primary mb-2">{t('owed.title')}</h1>
        <p className="text-gray-600">{t('owed.description')}</p>
        {askReleased && (
          <Button variant="primary" className="mt-3" onClick={() => setAsking(true)}>
            {t('ask_payment.button')}
          </Button>
        )}
      </section>
      {asking && <AskForPaymentDialog person={null} onClose={() => setAsking(false)} />}

      {error && (
        <div className="alert-error" role="alert">
          {friendlyError(error, t)}
        </div>
      )}
      {isLoading && <p role="status">{t('common.loading')}</p>}

      {!isLoading && !error && clients.length === 0 && (
        <EmptyState title={t('owed.nothing_title')} description={t('owed.nothing_description')} />
      )}

      {clients.length > 0 && (
        <>
          <Card className="p-4" data-testid="owed-total">
            <p className="text-sm text-gray-600">{t('owed.total_label')}</p>
            <p className="text-2xl font-semibold text-gray-900">{formatCurrency(total, currency, locale)}</p>
            <p className="text-sm text-gray-600">{t('owed.from_clients', { count: clients.length })}</p>
          </Card>

          <div className="flex flex-wrap gap-2">
            <label className="min-w-[12rem] flex-1">
              <span className="sr-only">{t('owed.search')}</span>
              <Input type="search" value={search} placeholder={t('owed.search')} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <label className="w-auto">
              <span className="sr-only">{t('owed.sort_label')}</span>
              <Select value={sort} onChange={(e) => setSort(e.target.value as OwedSort)}>
                <option value="oldest">{t('owed.sort.oldest')}</option>
                <option value="biggest">{t('owed.sort.biggest')}</option>
                <option value="name">{t('owed.sort.name')}</option>
              </Select>
            </label>
          </div>

          {shown.length === 0 ? (
            <p className="text-sm text-gray-600">{t('owed.no_match')}</p>
          ) : (
            <ul className="space-y-3" aria-label={t('owed.title')}>
              {shown.map((client) => (
                <OwedClientCard
                  key={client.personId}
                  client={client}
                  open={open === client.personId}
                  onToggle={() => setOpen(open === client.personId ? null : client.personId)}
                  panelId={`${id}-${client.personId}`}
                />
              ))}
            </ul>
          )}
        </>
      )}

      <HealthFundOwed />
    </div>
  );
}

function OwedClientCard({
  client,
  open,
  onToggle,
  panelId,
}: {
  client: OwedClient;
  open: boolean;
  onToggle: () => void;
  panelId: string;
}) {
  const { t, i18n } = useTranslation();
  const locale = localeFor(i18n.language);
  const proof = client.items.some((i) => i.proofSent);
  return (
    <li>
      <Card className="p-4" data-testid="owed-client">
        <button
          type="button"
          className="flex w-full items-start justify-between gap-3 text-start"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
        >
          <span className="min-w-0">
            <span className="block font-semibold">{client.personName}</span>
            <span className="block text-sm text-gray-600">
              {t('owed.items', { count: client.items.length })}
              {client.since ? ` · ${t('owed.since', { date: owedDate(client.since, i18n.language) })}` : ''}
            </span>
          </span>
          <span className="shrink-0 text-lg font-semibold">
            {formatCurrency(client.totalMinor, client.currency, locale)}{' '}
            <span aria-hidden="true" className="text-gray-400">
              {open ? '▾' : i18n.dir() === 'rtl' ? '◂' : '▸'}
            </span>
          </span>
        </button>
        {!open && proof && <p className="mt-2 text-sm text-gray-600">{t('owed.proof_sent')}</p>}
        {open && (
          <div id={panelId}>
            <ul className="divide-y divide-gray-100 border-t border-gray-100 mt-3">
              {client.items.map((item) => (
                <OwedItemRow key={item.key} item={item} />
              ))}
            </ul>
            <Link to={personPagePath(client.personId)} className="text-sm text-primary underline underline-offset-2">
              {t('owed.client_page')}
            </Link>
          </div>
        )}
      </Card>
    </li>
  );
}
