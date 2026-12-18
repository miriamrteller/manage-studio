import { useTranslation } from 'react-i18next';
import { formatCurrency, localeFor } from '@shared/format';
import { useTenant } from '@/hooks/useTenant';
import { useOwed } from '../hooks/useOwed';
import { OwedItemRow } from './OwedItemRow';
import { currencyOf } from '@shared/currency';

/**
 * Top of a client's page: what they owe, item by item, each with Record payment and a
 * reminder right there; "Owes nothing" when all is paid. Same numbers as Finance > Owed to you.
 */
export function ClientOwesBox({ personId }: { personId: string }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const { clients, isLoading } = useOwed({ personId });
  if (isLoading) return null;
  const locale = localeFor(i18n.language);
  const client = clients[0];

  if (!client) {
    return (
      <section className="rounded border border-border px-3 py-2 text-sm" aria-label={t('owed.box_title')} data-testid="client-owes">
        <span className="font-medium">{t('owed.box_title')}: </span>
        {t('owed.box_nothing')}
      </section>
    );
  }

  return (
    <section
      className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900"
      aria-labelledby="client-owes-title"
      data-testid="client-owes"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 id="client-owes-title" className="font-semibold">
          {t('owed.box_title')}
        </h3>
        <p className="text-lg font-semibold">
          {formatCurrency(client.totalMinor, currencyOf(client.currency, tenant?.currency), locale)}
        </p>
      </div>
      <ul className="divide-y divide-amber-200">
        {client.items.map((item) => (
          <OwedItemRow key={item.key} item={item} />
        ))}
      </ul>
    </section>
  );
}
