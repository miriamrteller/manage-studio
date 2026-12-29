import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/modal';
import { useTenant } from '@/hooks/useTenant';
import { RecordAnyPaymentForm } from '@/features/finance/components/RecordAnyPaymentForm';
import { JustRecordedReceipt } from '@/features/receipts/JustRecordedReceipt';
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
  const [recorded, setRecorded] = useState(false);
  const title = person ? t('client_actions.payment.title', { name: person.name }) : t('pages.admin.overview.record_payment');
  return (
    <Modal isOpen title={title} onClose={onClose} size="xl">
      {/* A receipt left for later: its box is on the page behind this window, so show it here too. */}
      {recorded && <JustRecordedReceipt />}
      <RecordAnyPaymentForm
        prefill={person ? { person, ...(offeringId ? { offeringId } : {}) } : undefined}
        onRecorded={() => {
          setRecorded(true);
          if (person) invalidateAfterOfflinePayment(queryClient, tenant?.id, person.id);
          void queryClient.invalidateQueries({ queryKey: queryKeys.paymentsLog() });
        }}
      />
    </Modal>
  );
}
