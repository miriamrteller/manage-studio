import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { AskForPaymentDialog } from '@/features/ask-payment/AskForPaymentDialog';
import { RecordPaymentDialog } from './RecordPaymentDialog';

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
  /** The project or booking the payment is for, when started from it. */
  engagementId?: string;
  ask?: boolean;
  record?: boolean;
  /** Primary where asking is the next step: something waiting for payment. */
  askVariant?: 'primary' | 'outline';
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<'ask' | 'record' | null>(null);
  const close = () => setOpen(null);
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
      {open === 'ask' && <AskForPaymentDialog person={person} engagementId={engagementId} onClose={close} />}
      {open === 'record' && <RecordPaymentDialog person={person} offeringId={offeringId} onClose={close} />}
    </>
  );
}
