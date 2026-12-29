import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useWorkModes } from '@/hooks/useWorkModes';
import { managePackagesPath } from '@/features/classes/lib/managePackagesPath';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/modal';
import { RecordAnyPaymentForm } from '@/features/finance/components/RecordAnyPaymentForm';
import { queryKeys } from '@/lib/queryKeys';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { AskForPaymentDialog } from '@/features/ask-payment/AskForPaymentDialog';
import { CALMER_LOOK_RELEASE } from '@/lib/calmerLook';

interface QuickActionsRowProps {
  onManageClasses?: () => void;
  onRecordPayment?: () => void;
  onSendNotification?: () => void;
  className?: string;
}

export const QuickActionsRow = ({
  onManageClasses,
  onRecordPayment,
  onSendNotification,
  className = '',
}: QuickActionsRowProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { classes: teachesClasses } = useWorkModes();
  const isReleased = useIsReleased();
  // Calmer look (owner, 26 Dec 2026): every studio's Home starts with the same quick buttons, led by
  // Ask for a payment (fewest steps to payment); the others are outlines, so one stands out.
  const calmer = isReleased(CALMER_LOOK_RELEASE);
  const ask = calmer && isReleased('ask_for_payment');
  const [asking, setAsking] = useState(false);
  const [recording, setRecording] = useState(false);
  const rest = calmer ? 'outline' : 'primary';

  return (
    <div className={className}>
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-gray-500">
        {t('pages.admin.overview.quick_actions')}
      </h3>
      <div className="flex flex-wrap gap-3">
        {ask && (
          <Button variant="primary" onClick={() => setAsking(true)}>
            {t('ask_payment.button')}
          </Button>
        )}
        <Button
          variant={ask ? rest : 'primary'}
          onClick={onManageClasses ?? (() => navigate(managePackagesPath(teachesClasses)))}
        >
          {/* The words follow the same tick as where it goes (managePackagesPath). */}
          {t(teachesClasses ? 'pages.admin.overview.manage_classes' : 'pages.admin.overview.manage_packages')}
        </Button>
        <Button
          variant={rest}
          onClick={onRecordPayment ?? (() => setRecording(true))}
        >
          {t('pages.admin.overview.record_payment')}
        </Button>
        <Button
          variant={rest}
          onClick={onSendNotification ?? (() => navigate('/admin/people/notifications'))}
        >
          {t('pages.admin.overview.send_notification')}
        </Button>
      </div>
      {recording && (
        <Modal isOpen title={t('pages.admin.overview.record_payment')} onClose={() => setRecording(false)} size="xl">
          <RecordAnyPaymentForm onRecorded={() => void queryClient.invalidateQueries({ queryKey: queryKeys.paymentsLog() })} />
        </Modal>
      )}
      {asking && <AskForPaymentDialog person={null} onClose={() => setAsking(false)} />}
    </div>
  );
};
