import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PhoneList } from '@/components/shared/table';
import { EmptyState } from '@/components/shared';
import { useQuoteList } from '../hooks/useQuotes';
import { formatQuoteDate } from '../lib/quoteFormat';
import { AutomaticEmailSettings } from './AutomaticEmailSettings';
import { QuoteStatusBadge } from './QuoteStatusBadge';
import { friendlyError } from '@/lib/userError';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { formatCurrency } from '@shared/format';
import { CALMER_LOOK_RELEASE } from '@/lib/calmerLook';

export function QuotesList() {
  const { t, i18n } = useTranslation();
  const isReleased = useIsReleased();
  const emailsMoved = isReleased('automatic_emails_one_place');
  // Calmer look (owner, 26 Dec 2026): on a phone the dates sit under the client, so nothing is cut.
  const calmer = isReleased(CALMER_LOOK_RELEASE);
  const phoneHidden = calmer ? ' hidden sm:table-cell' : '';
  const { data: quotes = [], isLoading, error } = useQuoteList();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">{t('pages.quotes.title')}</h1>
        <Link to="/admin/leads" className="text-sm underline">{t('pages.quotes.from_leads')}</Link>
      </div>
      <p className="text-sm text-muted-foreground">{t('pages.quotes.description')}</p>

      {isLoading && <p role="status">{t('common.loading')}</p>}
      {error instanceof Error && <div className="alert-error" role="alert">{friendlyError(error, t)}</div>}
      {!isLoading && quotes.length === 0 && (
        <EmptyState title={t('pages.quotes.empty_title')} message={t('pages.quotes.empty_message')} />
      )}

      {quotes.length > 0 && (
        <PhoneList>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="px-3 py-2 text-start">{t('pages.quotes.columns.client')}</th>
                <th className="px-3 py-2 text-start">{t('pages.quotes.columns.status')}</th>
                <th className="px-3 py-2 text-start">{t('pages.quotes.columns.total')}</th>
                <th className={`px-3 py-2 text-start${phoneHidden}`}>{t('pages.quotes.columns.shoot_date')}</th>
                <th className={`px-3 py-2 text-start${phoneHidden}`}>{t('pages.quotes.columns.valid_until')}</th>
              </tr>
            </thead>
            <tbody>
              {quotes.map((quote) => (
                <tr key={quote.id}>
                  <td className="px-3 py-2 font-medium">
                    <Link to={`/admin/projects/quotes/${quote.id}`} className="underline">
                      {quote.client_name ?? '—'}
                      {quote.title && <span className="ms-2 text-muted-foreground">· {quote.title}</span>}
                    </Link>
                    {calmer && quote.shoot_date && (
                      <span className="block text-xs font-normal text-muted-foreground sm:hidden">
                        {t('pages.quotes.columns.shoot_date')}: {formatQuoteDate(quote.shoot_date, i18n.language)}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2"><QuoteStatusBadge status={quote.status} /></td>
                  <td className="px-3 py-2">
                    <bdi>{formatCurrency(quote.total_minor, quote.currency, i18n.language)}</bdi>
                  </td>
                  <td className={`px-3 py-2${phoneHidden}`}>{formatQuoteDate(quote.shoot_date, i18n.language)}</td>
                  <td className={`px-3 py-2${phoneHidden}`}>{formatQuoteDate(quote.valid_until, i18n.language)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PhoneList>
      )}

      {emailsMoved ? (
        <p className="text-sm" data-tour="quotes-automatic">
          <Link to="/admin/people/notifications?tab=reminders" className="font-medium underline">
            {t('pages.quotes.automatic.moved_link')}
          </Link>
        </p>
      ) : (
        <AutomaticEmailSettings />
      )}
    </div>
  );
}
