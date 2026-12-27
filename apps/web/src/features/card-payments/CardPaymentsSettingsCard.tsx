import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { CardAccountForm } from '@/features/settings/components/TakbullOpenAccountForm';
import { PoweredByTakbull } from './PoweredByTakbull';
import { friendlyError } from '@/lib/userError';
import queryClient from '@/lib/query-client';
import { queryKeys } from '@/lib/queryKeys';
import { CardPaymentsWaiting } from './CardPaymentsWaiting';
import { useCardPayments, useSetCardPaymentsState } from './useCardPayments';

export const CARD_PAYMENTS_ANCHOR = 'card-payments';

function Status({ label }: { label: string }) {
  const { t } = useTranslation();
  return (
    <p className="text-sm">
      {t('card_payments.status_label')}: <span className="font-semibold">{label}</span>
    </p>
  );
}

/**
 * Settings → Payments → "Card payments" (owner, 23 Dec 2026: everything offered at sign-up is
 * also here later). One status line and one action for each step:
 * not set up → "Add card payments"; waiting for your details → the details form;
 * waiting for UPay → next steps, contacts, WhatsApp and "UPay approved me"; on.
 */
export function CardPaymentsSettingsCard() {
  const { t } = useTranslation();
  const info = useCardPayments();
  const setState = useSetCardPaymentsState();
  const [justOpened, setJustOpened] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const ready = info.shown;
  // Arriving from the Home card (#card-payments): bring the card into view once it's drawn.
  useEffect(() => {
    if (ready && window.location.hash === `#${CARD_PAYMENTS_ANCHOR}`) ref.current?.scrollIntoView({ block: 'start' });
  }, [ready]);

  if (!info.shown) return null;
  // A receipts account already open without cards: adding cards waits for Takbull's answer.
  if (info.state === null && !info.canAdd) return null;

  return (
    <section ref={ref} id={CARD_PAYMENTS_ANCHOR} className="space-y-3 max-w-lg scroll-mt-20" aria-labelledby="card-payments-title">
      <h2 id="card-payments-title" className="text-lg font-semibold text-foreground">{t('card_payments.title')}</h2>
      {info.state === null && (
        <>
          <p className="text-sm text-muted-foreground">{t('card_payments.intro')}</p>
          <Status label={t('card_payments.status_none')} />
          <p className="text-sm text-muted-foreground">{t('card_payments.none_hint')}</p>
          <Button type="button" variant="primary" isLoading={setState.isPending} disabled={setState.isPending} onClick={() => setState.mutate('wanted')}>
            {t('card_payments.add')}
          </Button>
          {setState.isError && <p className="text-sm text-destructive" role="alert">{friendlyError(setState.error, t)}</p>}
        </>
      )}
      {info.state === 'wanted' && (
        <>
          <Status label={t('card_payments.status_wanted')} />
          <p className="text-sm text-muted-foreground">{t('card_payments.wanted_hint')}</p>
          <PoweredByTakbull />
          {info.canOpenAccount ? (
            <CardAccountForm textKey="card_payments.form" showTitle={false} onOpened={() => {
                setJustOpened(true);
                void queryClient.invalidateQueries({ queryKey: queryKeys.cardPayments() });
              }} />
          ) : (
            <p className="text-sm" role="status">{t('card_payments.form.error_not_available')}</p>
          )}
          {!justOpened && (
            <Button type="button" variant="ghost" disabled={setState.isPending} onClick={() => setState.mutate(null)}>
              {t('card_payments.not_now')}
            </Button>
          )}
        </>
      )}
      {info.state === 'waiting' && (
        <>
          <Status label={t('card_payments.status_waiting')} />
          <CardPaymentsWaiting />
        </>
      )}
      {info.state === 'on' && (
        <>
          <Status label={t('card_payments.status_on')} />
          <p className="text-sm text-muted-foreground">{t('card_payments.on_hint')}</p>
        </>
      )}
    </section>
  );
}
