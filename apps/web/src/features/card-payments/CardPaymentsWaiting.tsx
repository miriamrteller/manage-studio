import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { UPAY_CONTACT, upayStatusMessage, upayWhatsAppUrl, type UpayMessageWords } from '@shared/cardOnboarding';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { fetchUpayLookupDetails } from './services/cardPaymentsService';
import { friendlyError } from '@/lib/userError';
import { queryKeys } from '@/lib/queryKeys';
import { useSetCardPaymentsState } from './useCardPayments';

type TFn = (key: string) => string;

function words(t: TFn): UpayMessageWords {
  const w = (k: string) => t(`card_payments.message.${k}`);
  return {
    greeting: w('greeting'),
    ask: w('ask'),
    businessName: w('businessName'),
    businessNumber: w('businessNumber'),
    phone: w('phone'),
    email: w('email'),
    thanks: w('thanks'),
  };
}

/**
 * "Waiting for UPay": what happens next (as UPay's own website describes it, since it isn't
 * confirmed for studios that come through the receipts account), UPay's phone and WhatsApp,
 * a ready-written WhatsApp message, and the button that turns card payments on.
 */
export function CardPaymentsWaiting() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const turnOn = useSetCardPaymentsState();

  // What we hold that helps UPay find the application. Never the owner's ID or bank details.
  const details = useQuery({
    queryKey: queryKeys.takbullOpenAccountPrefill(tenant?.id),
    enabled: !!tenant?.id,
    queryFn: fetchUpayLookupDetails,
  });
  const d = details.data;
  const message = upayStatusMessage(
    { businessName: d?.businessName, businessNumber: d?.businessNumber, phone: d?.phone, email: d?.businessEmail },
    words(i18n.getFixedT('he')),
    words(i18n.getFixedT('en')),
  );

  return (
    <div className="space-y-3 text-sm">
      <p>{t('card_payments.waiting_intro')}</p>
      <p>{t('card_payments.waiting_next')}</p>
      <ul className="list-disc space-y-1 ps-5">
        <li>{t('card_payments.waiting_step_documents')}</li>
        <li>{t('card_payments.waiting_step_contract')}</li>
        <li>{t('card_payments.waiting_step_meeting')}</li>
      </ul>
      <p className="text-muted-foreground">{t('card_payments.waiting_payout')}</p>
      <p className="text-muted-foreground">
        {t('card_payments.upay_phone')}: <bdi className="whitespace-nowrap" dir="ltr">{UPAY_CONTACT.phone}</bdi>, {t('card_payments.upay_phone_hours')}
        <br />
        {t('card_payments.upay_whatsapp')}: <bdi className="whitespace-nowrap" dir="ltr">{UPAY_CONTACT.whatsapp}</bdi>, {t('card_payments.upay_whatsapp_hours')}
      </p>
      <div className="flex flex-wrap gap-3">
        <a
          href={upayWhatsAppUrl(message)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center rounded-[var(--radius-button)] bg-[#1f7a4d] px-4 py-2 font-medium text-white focus-visible:outline-2 outline-offset-2"
        >
          {t('card_payments.whatsapp_button')}
        </a>
      </div>
      <p className="text-xs text-muted-foreground">{t('card_payments.whatsapp_hint')}</p>
      <div className="space-y-1 pt-1">
        <Button type="button" variant="outline" isLoading={turnOn.isPending} disabled={turnOn.isPending} onClick={() => turnOn.mutate('on')}>
          {t('card_payments.turn_on')}
        </Button>
        <p className="text-xs text-muted-foreground">{t('card_payments.turn_on_hint')}</p>
        {turnOn.isError && (
          <p className="text-sm text-destructive" role="alert">{friendlyError(turnOn.error, t)}</p>
        )}
      </div>
    </div>
  );
}
