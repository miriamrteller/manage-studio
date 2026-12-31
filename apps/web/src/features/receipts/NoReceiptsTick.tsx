import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { CARD_SERVICE_MAY_EMAIL_RECEIPT } from '@shared/paymentReceipt';
import { SavedMark } from '@/components/ui/saved-mark';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { ClientReceiptSettings } from './clientReceiptSettings';

/**
 * "No receipts sent, and no sign-in, for this client" (owner, 29 Dec 2026: "I don't want certain clients to
 * get any communication for receipts whether it's an email with the receipt or login to get it").
 * One tick for the client and all their payments, saved the moment it is pressed. The same tick
 * sits under the email on a payment and under the client's details.
 */
export function NoReceiptsTick({
  target,
  on,
  onChanged,
  disabled = false,
}: {
  target: { personId: string } | { incomeId: string };
  on: boolean;
  onChanged?: () => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const id = useId();
  const [justSaved, setJustSaved] = useState(false);

  const save = useMutation({
    mutationFn: (next: boolean) => ClientReceiptSettings.setNoReceipts(target, next),
    onSuccess: async () => {
      setJustSaved(true);
      await Promise.all(
        [
          queryKeys.importedIncome(),
          queryKeys.paymentReceipt(),
          queryKeys.paymentsTodoReceipts(),
          queryKeys.studentDetailPerson(),
          queryKeys.studentDetailGuardian(),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      onChanged?.();
    },
  });
  useEffect(() => {
    if (!justSaved) return;
    const timer = setTimeout(() => setJustSaved(false), 4000);
    return () => clearTimeout(timer);
  }, [justSaved]);

  const checked = save.isPending ? save.variables === true : on;
  const cardService = tenant?.payment_provider ?? '';
  const mayEmail = CARD_SERVICE_MAY_EMAIL_RECEIPT.includes(cardService);

  return (
    <div className="text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label className="flex items-center gap-2" htmlFor={id}>
          <input
            id={id}
            type="checkbox"
            checked={checked}
            disabled={disabled || save.isPending}
            aria-describedby={checked ? `${id}-what` : undefined}
            onChange={(e) => save.mutate(e.target.checked)}
          />
          {t('finance.no_receipts.tick')}
        </label>
        <SavedMark show={justSaved && !save.isPending} />
      </div>
      {save.isError && (
        <p className="mt-1 text-xs text-destructive" role="alert">
          {t('common.saveFailed')}
        </p>
      )}
      {checked && (
        <p id={`${id}-what`} className="mt-1 text-xs text-gray-600">
          {t('finance.no_receipts.what')}
          {mayEmail && ` ${t('finance.no_receipts.card_service', { provider: t(`settings.provider_names.${cardService}`) })}`}
        </p>
      )}
    </div>
  );
}
