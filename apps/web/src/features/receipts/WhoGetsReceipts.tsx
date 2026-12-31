import { useTranslation } from 'react-i18next';
import { EmailMeEveryReceipt } from './EmailMeEveryReceipt';

/**
 * Who a receipt goes to, said once and plainly where receipts are made (owner, 29 Dec 2026: "where
 * is the options for choosing who to send receipts for"): the studio's own switch, and where the
 * choice for a client is.
 */
export function WhoGetsReceipts() {
  const { t } = useTranslation();
  return (
    <section className="space-y-3 rounded border bg-gray-50 p-3 text-sm" aria-labelledby="who-gets-receipts" data-testid="who-gets-receipts">
      <h2 id="who-gets-receipts" className="font-semibold">
        {t('finance.who_gets.title')}
      </h2>
      <EmailMeEveryReceipt />
      <ul className="space-y-1">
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
