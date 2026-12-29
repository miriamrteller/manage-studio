import { useTranslation } from 'react-i18next';
import { useStudioAddresses } from './receiptEmails';

/**
 * Who a receipt goes to, said once and plainly where receipts are made (owner, 29 Dec 2026: "where
 * is the options for choosing who to send receipts for"; "it should always send to the studio").
 */
export function WhoGetsReceipts() {
  const { t } = useTranslation();
  const mine = useStudioAddresses();
  return (
    <section className="rounded border bg-gray-50 p-3 text-sm" aria-labelledby="who-gets-receipts" data-testid="who-gets-receipts">
      <h3 id="who-gets-receipts" className="font-semibold">
        {t('finance.who_gets.title')}
      </h3>
      <ul className="mt-1 space-y-1">
        <li>
          <span className="font-medium">{t('finance.who_gets.you')}</span> {t('finance.who_gets.you_always')}{' '}
          {mine.length > 0 && <bdi dir="ltr" className="text-gray-600 [overflow-wrap:anywhere]">{mine.join(', ')}</bdi>}
        </li>
        <li>
          <span className="font-medium">{t('finance.who_gets.client')}</span> {t('finance.who_gets.client_when')}
        </li>
        <li>
          <span className="font-medium">{t('finance.who_gets.nobody')}</span> {t('finance.who_gets.nobody_how')}
        </li>
      </ul>
    </section>
  );
}

/** One line under a payment being recorded or a receipt being sent: the studio's own copy. */
export function StudioCopyLine() {
  const { t } = useTranslation();
  const mine = useStudioAddresses();
  return (
    <p className="text-sm text-gray-600">
      {t('finance.who_gets.copy')} <bdi dir="ltr" className="[overflow-wrap:anywhere]">{mine.join(', ')}</bdi>
    </p>
  );
}
