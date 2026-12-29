import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/modal';
import { useTenant } from '@/hooks/useTenant';
import { RecordAnyPaymentForm } from '@/features/finance/components/RecordAnyPaymentForm';
import { invalidateAfterOfflinePayment } from '@/features/students/lib/offlinePaymentCaches';
import { queryKeys } from '@/lib/queryKeys';

/** Record a payment in a window over the page: for one client, or (from Home) anyone. */
export function RecordPaymentDialog({
  person = null,
  offeringId,
  onClose,
}: {
  person?: { id: string; name: string } | null;
  /** The class the payment is for, when started from it. */
  offeringId?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const tenant = useTenant();
  const title = person ? t('client_actions.payment.title', { name: person.name }) : t('pages.admin.overview.record_payment');
  return (
    <Modal isOpen title={title} onClose={onClose} size="xl">
      <RecordAnyPaymentForm
        prefill={person ? { person, ...(offeringId ? { offeringId } : {}) } : undefined}
        onRecorded={() => {
          if (person) invalidateAfterOfflinePayment(queryClient, tenant?.id, person.id);
          void queryClient.invalidateQueries({ queryKey: queryKeys.paymentsLog() });
        }}
      />
    </Modal>
  );
}
