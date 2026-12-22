import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@shared/format';

/**
 * "₪1,400 still to pay · Pay": the same bar for every client, parents and project clients
 * alike (audit C15). Information only, never in the way; the button is left out when
 * there is nowhere to pay from here.
 */
export function StillToPayBar({
  amountMinor,
  currency,
  action,
}: {
  amountMinor: number;
  currency: string;
  action?: { label: string; onClick: () => void } | null;
}) {
  const { t, i18n } = useTranslation();
  if (amountMinor <= 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
      <p className="font-medium text-amber-900">
        {t('pages.client_portal.to_pay_notice', { amount: formatCurrency(amountMinor, currency, i18n.language) })}
      </p>
      {action && (
        <Button size="sm" variant="primary" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
}
