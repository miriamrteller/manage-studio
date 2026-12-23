import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useTenant } from '@/hooks/useTenant';
import { invalidateAfterOfflinePayment } from '@/features/students/lib/offlinePaymentCaches';
import { RecordAnyPaymentForm } from '@/features/finance/components/RecordAnyPaymentForm';
import { EmailClientsDialog } from './EmailClientsDialog';
import { ClientDiscountDialog } from './ClientDiscountDialog';
import { SendLinkDialog } from './SendLinkDialog';
import type { ClientTarget } from './clientActionsService';
import { AskForPaymentDialog } from '@/features/ask-payment/AskForPaymentDialog';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';

import { queryKeys } from '@/lib/queryKeys';
type Open = 'email' | 'discount' | 'link' | 'enrol_reminder' | 'payment' | 'ask' | null;

/**
 * The actions a studio takes for clients, started from the clients themselves (owner, 2 Dec
 * 2026): on a client's own page for one client, and in the bar over the Clients table for every
 * ticked row. `extra` adds the caller's own buttons (Enrol) to the same row.
 */
export function ClientActions({
  clients,
  extra,
  size = 'sm',
}: {
  clients: ClientTarget[];
  extra?: ReactNode;
  size?: 'sm' | 'md';
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const tenant = useTenant();
  const { classes } = useWorkModes();
  const askReleased = useIsReleased()('ask_for_payment');
  const [open, setOpen] = useState<Open>(null);
  const people = clients.filter((c): c is ClientTarget & { personId: string } => !!c.personId);
  const one = people.length === 1 ? people[0] : null;
  const close = () => setOpen(null);

  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('client_actions.group_label')}>
        {/* Fewest steps to payment, whatever the way of working (owner, 23 Dec 2026). */}
        {one && askReleased && (
          <Button variant="primary" size={size} onClick={() => setOpen('ask')}>
            {t('ask_payment.button')}
          </Button>
        )}
        <Button variant="outline" size={size} disabled={people.length === 0} onClick={() => setOpen('email')}>
          {t('client_actions.email.button')}
        </Button>
        {classes && (
          <Button variant="outline" size={size} disabled={people.length === 0} onClick={() => setOpen('discount')}>
            {t('client_actions.discount.button')}
          </Button>
        )}
        <Button variant="outline" size={size} disabled={people.length === 0} onClick={() => setOpen('link')}>
          {t('client_actions.link.button')}
        </Button>
        {/* A ready reminder to enrol, always one press away (owner, 13 Dec 2026). */}
        {classes && (
          <Button variant="outline" size={size} disabled={people.length === 0} onClick={() => setOpen('enrol_reminder')}>
            {t('client_actions.link.enrol_reminder_button')}
          </Button>
        )}
        {one && (
          <Button variant="outline" size={size} onClick={() => setOpen('payment')}>
            {t('client_actions.payment.button')}
          </Button>
        )}
        {extra}
      </div>

      {open === 'email' && (
        <EmailClientsDialog target={{ kind: 'people', personIds: people.map((p) => p.personId) }} onClose={close} />
      )}
      {open === 'discount' && <ClientDiscountDialog clients={people} onClose={close} />}
      {open === 'link' && <SendLinkDialog recipients={people} onClose={close} />}
      {open === 'enrol_reminder' && (
        <SendLinkDialog
          recipients={people}
          onClose={close}
          initialChoice="enrol_reminder"
          title={t('client_actions.link.enrol_reminder_title')}
        />
      )}
      {open === 'ask' && one && (
        <AskForPaymentDialog person={{ id: one.personId, name: one.name }} onClose={close} />
      )}
      {open === 'payment' && one && (
        <Modal isOpen title={t('client_actions.payment.title', { name: one.name })} onClose={close} size="xl">
          <RecordAnyPaymentForm
            prefill={{ person: { id: one.personId, name: one.name } }}
            onRecorded={() => {
              invalidateAfterOfflinePayment(queryClient, tenant?.id, one.personId);
              void queryClient.invalidateQueries({ queryKey: queryKeys.paymentsLog() });
            }}
          />
        </Modal>
      )}
    </>
  );
}

/** The bar over a table once rows are ticked: how many, the actions, and Clear. */
export function SelectionBar({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  if (count === 0) return null;
  return (
    <div
      role="region"
      aria-label={t('client_actions.selection_label')}
      // Sticks just under the header and the page tabs (AreaTabs), which also stay in view.
      className="card sticky top-24 z-10 flex flex-wrap items-center gap-3 p-3"
    >
      <span className="text-sm font-medium" role="status">
        {t('client_actions.selected', { count })}
      </span>
      {children}
      <Button variant="ghost" size="sm" onClick={onClear}>
        {t('client_actions.clear')}
      </Button>
    </div>
  );
}
