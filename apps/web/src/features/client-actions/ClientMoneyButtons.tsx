import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useTenant } from '@/hooks/useTenant';
import { AskForPaymentDialog } from '@/features/ask-payment/AskForPaymentDialog';
import { RecordAnyPaymentForm } from '@/features/finance/components/RecordAnyPaymentForm';
import { invalidateAfterOfflinePayment } from '@/features/students/lib/offlinePaymentCaches';
import { queryKeys } from '@/lib/queryKeys';

/**
 * Ask for a payment and Record a payment for one client, wherever they show (owner, 29 Dec 2026).
 * The same two windows as on the client's own page, with the client already picked.
 */
export function ClientMoneyButtons({
  person,
  offeringId,
  engagementId,
  ask = true,
  record = true,
  askVariant = 'outline',
}: {
  person: { id: string; name: string };
  /** The class the payment is for, when started from it. */
  offeringId?: string;
  /** The project the payment is for, when started from it. */
  engagementId?: string;
  ask?: boolean;
  record?: boolean;
  /** Primary where asking is the next step: something waiting for payment. */
  askVariant?: 'primary' | 'outline';
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const tenant = useTenant();
  const [open, setOpen] = useState<'ask' | 'record' | null>(null);
  return (
    <>
      {ask && (
        <Button type="button" size="sm" variant={askVariant} onClick={() => setOpen('ask')}>
          {t('ask_payment.button')}
        </Button>
      )}
      {record && (
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen('record')}>
          {t('client_actions.payment.button')}
        </Button>
      )}
      {open === 'ask' && <AskForPaymentDialog person={person} engagementId={engagementId} onClose={() => setOpen(null)} />}
      {open === 'record' && (
        <Modal isOpen title={t('client_actions.payment.title', { name: person.name })} onClose={() => setOpen(null)} size="xl">
          <RecordAnyPaymentForm
            prefill={{ person, ...(offeringId ? { offeringId } : {}) }}
            onRecorded={() => {
              invalidateAfterOfflinePayment(queryClient, tenant?.id, person.id);
              void queryClient.invalidateQueries({ queryKey: queryKeys.paymentsLog() });
            }}
          />
        </Modal>
      )}
    </>
  );
}
